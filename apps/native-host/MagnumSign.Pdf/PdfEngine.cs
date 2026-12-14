using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using iText.Forms;
using iText.Kernel.Exceptions;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Annot;
using iText.Signatures;
using MagnumSign.Core;
using MagnumSign.Cryptography;

namespace MagnumSign.Pdf;

public static class PdfEngine
{
    internal const int InputLimit = 32 * 1024 * 1024;
    internal const int OutputLimit = InputLimit + 2 * 1024 * 1024;
    internal const int SignatureLimit = 32;
    private const int PageLimit = 1000;

    public static PdfInfo Inspect(byte[] pdf, SignOptions? placement = null) =>
        Guard(() => InspectInternal(pdf, placement, out _, out _));

    public static SignatureReport[] Verify(byte[] pdf) => Guard(() =>
    {
        using var doc = new PdfDocument(Reader(pdf, OutputLimit));
        CheckStructure(doc);
        return SignatureVerifier.Check(pdf, doc).Select(e => e.Report).ToArray();
    });

    public static byte[] Sign(byte[] pdf, X509Certificate2 certificate, X509Certificate2[] chain,
        SignOptions options, StampIdentity identity) =>
        SignUsing(pdf, certificate, chain, options, identity, TimestampClient.GetToken);

    internal static byte[] SignUsing(byte[] pdf, X509Certificate2 certificate, X509Certificate2[] chain,
        SignOptions options, StampIdentity identity, Func<string, byte[], byte[]> requestTimestamp) => Guard(() =>
    {
        if (!string.IsNullOrEmpty(options.TsaUrl)) TimestampClient.ValidateEndpoint(options.TsaUrl);
        var before = InspectInternal(pdf, options, out var previousNames, out bool overlap);
        if (overlap) options = options with { Stamp = options.Stamp with { Opacity = 0 } };
        CheckCertificate(certificate, chain);
        var now = DateTimeOffset.Now;
        bool adRb = identity.IcpBrasil && options.BasicIcp && string.IsNullOrEmpty(options.TsaUrl);

        var rectangle = new Rectangle((float)options.X, (float)options.Y, (float)options.Width, (float)options.Height);
        string name = $"MagnumSign_{Guid.NewGuid():N}";
        var properties = new SignerProperties().SetFieldName(name)
            .SetPageNumber(options.Page).SetPageRect(rectangle)
            .SetSignatureCreator("Magnum Sign").SetClaimedSignDate(now.LocalDateTime);
        if (options.Stamp.Reason.Length != 0) properties.SetReason(options.Stamp.Reason);
        if (options.Stamp.Location.Length != 0) properties.SetLocation(options.Stamp.Location);

        using var output = new MemoryStream();
        using var reader = Reader(pdf, InputLimit);
        var signer = new IncrementalSigner(reader, output, options, identity, now);
        signer.SetSignerProperties(properties);
        // A resposta do serviço de carimbo é limitada a 256 KiB, além do espaço para a cadeia.
        int capacity = string.IsNullOrEmpty(options.TsaUrl) ? 64 * 1024 : 320 * 1024;
        signer.SignExternalContainer(new CmsContainer(certificate, chain, adRb, options.TsaUrl, requestTimestamp), capacity);
        byte[] result = output.ToArray();
        if (result.Length > OutputLimit || !result.AsSpan().StartsWith(pdf))
            throw new SignException("PDF_PRESERVATION", "Não foi possível preservar o arquivo original.");

        // Não disponibilizar bytes ao host se a atualização deixou de preservar ou autenticar qualquer revisão.
        using var check = new PdfDocument(Reader(result, OutputLimit));
        CheckStructure(check);
        var entries = SignatureVerifier.Check(result, check);
        var reports = entries.Select(e => e.Report).ToArray();
        if (reports.Length != before.SignatureCount + 1 || reports.Any(r => !r.Integrity)
            || !reports.Take(before.SignatureCount).Select(r => r.Name).SequenceEqual(previousNames)
            || !reports[^1].CoversWholeDocument || reports[^1].LegacySha1 || reports[^1].Name != name
            || reports[^1].Thumbprint != certificate.Thumbprint ||
            (adRb && !entries[^1].AdRb) ||
            (!string.IsNullOrEmpty(options.TsaUrl) && !entries[^1].TimestampVerified))
            throw new SignException("PDF_VERIFY", "A verificação do PDF assinado falhou. A saída foi descartada.");
        return result;
    });

    private static PdfInfo InspectInternal(byte[] pdf, SignOptions? placement,
        out string[] previousNames, out bool overlap)
    {
        using var doc = new PdfDocument(Reader(pdf, InputLimit));
        CheckStructure(doc);
        var root = doc.GetCatalog().GetPdfObject();
        // A criação de um widget novo pode ser vedada mesmo se o preenchimento de campos for permitido.
        // Não interpretar permissões condicionais como autorização para criar um campo.
        if (root.ContainsKey(PdfName.Perms)) throw Restricted();
        if (root.GetAsDictionary(PdfName.AcroForm)?.ContainsKey(PdfName.XFA) == true)
            throw new SignException("PDF_XFA", "PDF com formulário dinâmico XFA não é compatível.");
        var util = new SignatureUtil(doc);
        var signatures = util.GetSignatureNames();
        if (signatures.Count >= SignatureLimit)
            throw new SignException("PDF_LIMIT", "Quantidade máxima de assinaturas atingida.");
        previousNames = signatures.ToArray();
        overlap = false;
        var form = PdfAcroForm.GetAcroForm(doc, false);
        if (form != null)
        {
            foreach (var field in form.GetAllFormFields())
            {
                if (!PdfName.Sig.Equals(field.Value.GetFormType())) continue;
                var dictionary = field.Value.GetPdfObject();
                if (dictionary.ContainsKey(PdfName.Lock)) throw Restricted();
                if (dictionary.ContainsKey(PdfName.V) && !signatures.Contains(field.Key))
                    throw new SignException("PDF_FIELD", "Há um campo de assinatura inconsistente no documento.");
            }
        }
        foreach (string name in signatures)
        {
            var dictionary = util.GetSignatureDictionary(name);
            if (dictionary.ContainsKey(PdfName.Reference)) throw Restricted();
        }

        if (placement != null) CheckPosition(doc, placement);
        var warnings = new List<string>();
        if (signatures.Count != 0)
        {
            var reports = SignatureVerifier.Check(pdf, doc);
            if (reports.FirstOrDefault(sig => !sig.Report.Integrity) is { } failed)
            {
                if (failed.Unsupported)
                    throw new SignException("PDF_SIGNATURE_FORMAT", $"O Magnum Sign ainda não lê o formato da assinatura da revisão {failed.Report.Revision}. A assinatura do PDF foi interrompida.");
                throw new SignException("PDF_PRIOR", $"Não foi possível conferir a assinatura da revisão {failed.Report.Revision}. Verifique se o arquivo é a cópia original assinada.");
            }
            if (!reports[^1].Report.CoversWholeDocument)
                throw new SignException("PDF_MODIFIED", "Há alterações após a última assinatura. Revise o PDF antes de continuar.");
            overlap = placement != null && OverlapsSignature(doc, form!, previousNames, placement);
            if (overlap)
                warnings.Add("O novo selo ficará sobre outro, com fundo transparente. Confira se os dois nomes estão legíveis.");
            if (reports.Any(sig => sig.Report.LegacySha1))
                warnings.Add("Uma assinatura anterior usa SHA-1, um algoritmo antigo. Os dados conferem. Sua assinatura usará SHA-256.");
            if (reports.Any(sig => sig.Report.Chain != "trusted" || sig.Report.Revocation != "good"))
                warnings.Add("O Windows não confirmou a confiança ou a situação de revogação de pelo menos um certificado anterior.");
            warnings.Add("A nova assinatura mantém as anteriores em suas revisões originais. Alguns leitores podem indicar que houve uma alteração posterior.");
        }
        if (doc.GetReader().HasFixedXref()) throw InvalidPdf();
        return new PdfInfo(doc.GetNumberOfPages(), signatures.Count, warnings.ToArray());
    }

    // Compare os widgets da página escolhida em coordenadas PDF, inclusive quando /P está ausente.
    // Uma assinatura invisível (retângulo vazio) não altera a aparência do novo selo.
    private static bool OverlapsSignature(PdfDocument doc, PdfAcroForm form, string[] names, SignOptions placement)
    {
        var annotations = doc.GetPage(placement.Page).GetAnnotations()
            .Select(annotation => annotation.GetPdfObject()).ToHashSet();
        foreach (var name in names)
        {
            var field = form.GetField(name) ?? throw InvalidPdf();
            foreach (var widget in field.GetWidgets())
            {
                if (!annotations.Contains(widget.GetPdfObject()) ||
                    (widget.GetFlags() & (PdfAnnotation.HIDDEN | PdfAnnotation.NO_VIEW)) != 0 ||
                    widget.GetPdfObject().GetAsDictionary(PdfName.AP)?.ContainsKey(PdfName.N) != true)
                    continue;
                var rect = widget.GetRectangle()?.ToRectangle();
                if (rect != null && rect.GetWidth() > 0 && rect.GetHeight() > 0 &&
                    placement.X < rect.GetRight() && placement.X + placement.Width > rect.GetLeft() &&
                    placement.Y < rect.GetTop() && placement.Y + placement.Height > rect.GetBottom())
                    return true;
            }
        }
        return false;
    }

    private static void CheckStructure(PdfDocument doc)
    {
        if (doc.GetReader().IsEncrypted()) throw Protected();
        if (doc.GetReader().HasRebuiltXref() || doc.GetReader().HasFixedXref()) throw InvalidPdf();
        if (doc.GetNumberOfPages() is < 1 or > PageLimit)
            throw new SignException("PDF_LIMIT", $"São aceitos documentos de 1 a {PageLimit} páginas.");
    }

    internal static PdfReader Reader(byte[] bytes, int limit)
    {
        if (bytes.Length > limit)
            throw new SignException("PDF_SIZE", "O PDF supera o limite de tamanho.");
        if (!bytes.AsSpan().StartsWith("%PDF-"u8) || bytes.AsSpan().LastIndexOf("%%EOF"u8) < 0)
            throw InvalidPdf();
        var limits = new MemoryLimitsAwareHandler();
        limits.SetMaxNumberOfElementsInXrefStructure(200_000);
        limits.SetMaxSizeOfSingleDecompressedPdfStream(32 * 1024 * 1024);
        limits.SetMaxSizeOfDecompressedPdfStreamsSum(128L * 1024 * 1024);
        return new PdfReader(new MemoryStream(bytes, false), new ReaderProperties().SetMemoryLimitsAwareHandler(limits))
            .SetStrictnessLevel(PdfReader.StrictnessLevel.CONSERVATIVE);
    }

    private static void CheckPosition(PdfDocument doc, SignOptions options)
    {
        if (options.Page < 1 || options.Page > doc.GetNumberOfPages() || options.Rotation is not (0 or 90 or 180 or 270))
            throw InvalidPosition();
        var page = doc.GetPage(options.Page);
        var media = page.GetMediaBox();
        var crop = page.GetCropBox();
        double unit = page.GetPdfObject().GetAsNumber(PdfName.UserUnit)?.DoubleValue() ?? 1;
        var x = options.X;
        var y = options.Y;
        var w = options.Width;
        var h = options.Height;
        bool quarter = options.Rotation is 90 or 270;
        const double epsilon = .01;
        if (!double.IsFinite(x + y + w + h + unit) || unit <= 0 || unit > 75000 ||
            Math.Abs(x) > 1_000_000 || Math.Abs(y) > 1_000_000 ||
            (quarter ? h : w) * unit < 144 - epsilon || (quarter ? w : h) * unit < 48 - epsilon ||
            Math.Max(w, h) * unit > 14400 || x < Math.Max(media.GetLeft(), crop.GetLeft()) - epsilon ||
            y < Math.Max(media.GetBottom(), crop.GetBottom()) - epsilon ||
            x + w > Math.Min(media.GetRight(), crop.GetRight()) + epsilon ||
            y + h > Math.Min(media.GetTop(), crop.GetTop()) + epsilon)
            throw InvalidPosition();
        var s = options.Stamp;
        if (s == null || s.Model is not ("classic" or "legal" or "premium" or "minimal") ||
            s.Align is not ("left" or "center" or "right") || !double.IsFinite(s.Opacity) || s.Opacity is < 0 or > 1 ||
            s.Reason == null || s.Location == null || s.Reason.Length > 256 || s.Location.Length > 256 ||
            s.Reason.Any(char.IsControl) || s.Location.Any(char.IsControl))
            throw new SignException("STAMP_OPTIONS", "Confira a configuração do selo, o motivo e o local declarados.");
    }

    private static void CheckCertificate(X509Certificate2 certificate, X509Certificate2[] chain)
    {
        if (!certificate.HasPrivateKey ||
            chain.Length == 0 || !certificate.RawData.AsSpan().SequenceEqual(chain[0].RawData))
            throw new SignException("CERT_KEY", "A chave privada ou a cadeia do certificado não está disponível.");
        if (DateTime.Now < certificate.NotBefore || DateTime.Now > certificate.NotAfter)
            throw new SignException("CERT_DATE", "O certificado está fora do prazo de validade.");
        using RSA? rsa = certificate.GetRSAPublicKey();
        using ECDsa? ec = certificate.GetECDsaPublicKey();
        if (rsa is not { KeySize: >= 2048 } && ec is not { KeySize: >= 256 })
            throw new SignException("CERT_ALGORITHM", "É necessária uma chave RSA de 2048 bits ou ECDSA de 256 bits, no mínimo.");
    }

    private static T Guard<T>(Func<T> operation)
    {
        try { return operation(); }
        catch (BadPasswordException) { throw Protected(); }
        catch (MemoryLimitsAwareException) { throw new SignException("PDF_LIMIT", "O PDF excedeu os limites de processamento seguro."); }
        catch (Exception ex) when (ex is not (SignException or CryptographicException or OperationCanceledException or System.ComponentModel.Win32Exception or OutOfMemoryException))
        {
            throw InvalidPdf();
        }
    }

    private static SignException InvalidPdf() => new("PDF_INVALID", "PDF inválido, inconsistente ou incompatível com a assinatura incremental.");
    private static SignException Restricted() => new("PDF_RESTRICTED", "A criação de um campo foi bloqueada por restrições ou referências de assinatura (DocMDP, FieldMDP ou permissões).");
    private static SignException Protected() => new("PDF_PROTECTED", "PDF protegido. Abra uma versão autorizada sem criptografia.");
    private static SignException InvalidPosition() => new("PDF_POSITION", "Posicione o selo dentro da página, com pelo menos 144 × 48 pontos.");
}
