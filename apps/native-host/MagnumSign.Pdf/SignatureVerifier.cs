using System.Formats.Asn1;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using iText.Kernel.Pdf;
using iText.Signatures;
using MagnumSign.Core;
using MagnumSign.Certificates;
using MagnumSign.Cryptography;

namespace MagnumSign.Pdf;

internal static class SignatureVerifier
{
    private const string ContentTypeOid = "1.2.840.113549.1.9.3";
    private const string MessageDigestOid = "1.2.840.113549.1.9.4";
    private const string DataOid = "1.2.840.113549.1.7.1";
    private const string LegacySubFilter = "adbe.pkcs7.sha1";

    internal sealed record Entry(SignatureReport Report, bool AdRb, bool TimestampVerified, bool Unsupported = false);
    private readonly record struct Intervals(int First, int Second, int Tail)
    {
        public int Length => Second + Tail;
    }

    internal static Entry[] Check(byte[] bytes, PdfDocument document)
    {
        var util = new SignatureUtil(document);
        var names = util.GetSignatureNames();
        if (names.Count > PdfEngine.SignatureLimit)
            throw new SignException("PDF_LIMIT", "Quantidade máxima de assinaturas excedida.");
        var entries = new List<Entry>();
        int end = 0;
        foreach (string name in names)
        {
            int revision = util.GetRevision(name);
            try
            {
                var dictionary = util.GetSignatureDictionary(name);
                var range = Ranges(dictionary, bytes);
                if (range.First <= end) throw new InvalidDataException();
                bool final = range.Length == bytes.Length;
                CheckRevision(bytes, util, dictionary, name, range, final);
                var format = dictionary.GetAsName(PdfName.SubFilter)?.GetValue();
                if (format is "ETSI.CAdES.detached" or "adbe.pkcs7.detached" or "PBAD.PAdES" or LegacySubFilter)
                    entries.Add(CheckCms(bytes, dictionary, name, revision, range, final, format));
                else
                    entries.Add(new(new(name, "", false, final, revision, null, "Formato não suportado", "Não verificado"),
                        false, false, Unsupported: true));
                end = range.Length;
            }
            catch (Exception ex) when (ex is not OutOfMemoryException)
            {
                entries.Add(new(new(name, "", false, false, revision, null, "Não comprovada", "Não verificado"), false, false));
            }
        }
        return entries.ToArray();
    }

    // Um único intervalo excluído e exatamente o valor hexadecimal de /Contents.
    private static Intervals Ranges(PdfDictionary dict, byte[] bytes)
    {
        var ranges = dict.GetAsArray(PdfName.ByteRange);
        if (ranges == null || ranges.Size() != 4) throw new InvalidDataException();
        int Value(int i)
        {
            double value = ranges.GetAsNumber(i).DoubleValue();
            if (!(value >= 0 && value <= bytes.Length && value == Math.Truncate(value))) throw new InvalidDataException();
            return (int)value;
        }
        var range = new Intervals(Value(1), Value(2), Value(3));
        if (Value(0) != 0 || range.First < 5 || range.Tail < 5 || range.Second < range.First + 4 ||
            range.Length > bytes.Length || range.Second - range.First > 1024 * 1024 ||
            bytes[range.First] != '<' || bytes[range.Second - 1] != '>') throw new InvalidDataException();
        var expected = dict.GetAsString(PdfName.Contents).GetValueBytes();
        var encoded = bytes.AsSpan(range.First + 1, range.Second - range.First - 2);
        if (expected.Length * 2 != encoded.Length || !Convert.FromHexString(encoded).AsSpan().SequenceEqual(expected))
            throw new InvalidDataException();
        return range;
    }

    private static void CheckRevision(byte[] bytes, SignatureUtil util, PdfDictionary dictionary,
        string name, Intervals range, bool final)
    {
        if (final)
        {
            if (!util.SignatureCoversWholeDocument(name)) throw new InvalidDataException();
            return;
        }
        // Uma revisão antiga não cobre a última versão. Verificar a cobertura na revisão correta,
        // conferindo também os intervalos, a data declarada e os filtros do dicionário original.
        byte[] revision = bytes[..range.Length];
        using var old = new PdfDocument(PdfEngine.Reader(revision, PdfEngine.OutputLimit));
        var prior = new SignatureUtil(old);
        var original = prior.GetSignatureDictionary(name);
        if (!prior.SignatureCoversWholeDocument(name) || Ranges(original, revision) != range ||
            original.GetIndirectReference()?.GetOffset() != dictionary.GetIndirectReference()?.GetOffset() ||
            !original.GetAsName(PdfName.Filter).Equals(dictionary.GetAsName(PdfName.Filter)) ||
            !original.GetAsName(PdfName.SubFilter).Equals(dictionary.GetAsName(PdfName.SubFilter)) ||
            original.GetAsString(PdfName.M)?.ToString() != dictionary.GetAsString(PdfName.M)?.ToString())
            throw new InvalidDataException();
    }

    // ISO 32000-1, 12.8.3.3. O CMS antigo assina o próprio resumo SHA-1 do ByteRange.
    // Só a leitura de adbe.pkcs7.sha1 pode usar esse caminho. Toda emissão é SHA-256.
    private static SignedCms ReadLegacyCms(ReadOnlyMemory<byte> encoded, AsnReader envelope,
        byte[] pdf, Intervals range)
    {
        var wrapper = envelope.ReadSequence(new Asn1Tag(TagClass.ContextSpecific, 0, true));
        var digest = wrapper.ReadOctetString();
        wrapper.ThrowIfNotEmpty();
        envelope.ThrowIfNotEmpty();
        if (digest.Length != 20) throw new InvalidDataException();

        using var sha1 = IncrementalHash.CreateHash(HashAlgorithmName.SHA1);
        sha1.AppendData(pdf, 0, range.First);
        sha1.AppendData(pdf, range.Second, range.Tail);
        if (!CryptographicOperations.FixedTimeEquals(sha1.GetHashAndReset(), digest))
            throw new InvalidDataException();

        var cms = new SignedCms();
        cms.Decode(encoded.Span);
        if (cms.ContentInfo.ContentType.Value != DataOid ||
            !CryptographicOperations.FixedTimeEquals(cms.ContentInfo.Content, digest))
            throw new InvalidDataException();
        return cms;
    }

    private static Entry CheckCms(byte[] pdf, PdfDictionary dict, string name, int revision, Intervals range,
        bool final, string format)
    {
        bool legacy = format == LegacySubFilter;
        byte[] raw = dict.GetAsString(PdfName.Contents).GetValueBytes();
        var encoded = new AsnReader(raw, AsnEncodingRules.BER).ReadEncodedValue();
        if (raw.AsSpan(encoded.Length).ContainsAnyExcept((byte)0)) throw new InvalidDataException();
        var info = new AsnReader(encoded, legacy ? AsnEncodingRules.DER : AsnEncodingRules.BER).ReadSequence();
        if (info.ReadObjectIdentifier() != "1.2.840.113549.1.7.2") throw new InvalidDataException();
        var wrapper = info.ReadSequence(new Asn1Tag(TagClass.ContextSpecific, 0, true));
        var signed = wrapper.ReadSequence();
        wrapper.ThrowIfNotEmpty();
        info.ThrowIfNotEmpty();
        signed.ReadInteger();
        signed.ReadSetOf(true);
        var envelope = signed.ReadSequence();
        if (envelope.ReadObjectIdentifier() != DataOid) throw new InvalidDataException();

        SignedCms cms;
        if (legacy)
            cms = ReadLegacyCms(encoded, envelope, pdf, range);
        else
        {
            // Os demais formatos exigem conteúdo destacado. Nunca tentar o modo antigo por falha.
            envelope.ThrowIfNotEmpty();
            byte[] content = new byte[range.First + range.Tail];
            pdf.AsSpan(0, range.First).CopyTo(content);
            pdf.AsSpan(range.Second, range.Tail).CopyTo(content.AsSpan(range.First));
            cms = new SignedCms(new ContentInfo(content), detached: true);
            cms.Decode(encoded.Span);
        }
        if (cms.SignerInfos.Count != 1) throw new InvalidDataException();
        var signer = cms.SignerInfos[0];
        if (legacy && signer.DigestAlgorithm.Value is not ("1.3.14.3.2.26" or CmsContainer.Sha256 or
            "2.16.840.1.101.3.4.2.2" or "2.16.840.1.101.3.4.2.3"))
            throw new InvalidDataException();
        cms.CheckSignature(verifySignatureOnly: true);
        var cert = signer.Certificate ?? throw new CryptographicException();
        var attrs = signer.SignedAttributes;
        bool extraPathRestrictions = false;
        if (legacy && attrs.Count != 0)
        {
            var type = Attribute(attrs, ContentTypeOid) ?? throw new InvalidDataException();
            var oid = new AsnReader(type, AsnEncodingRules.DER);
            if (oid.ReadObjectIdentifier() != DataOid || Attribute(attrs, MessageDigestOid) == null)
                throw new InvalidDataException();
            oid.ThrowIfNotEmpty();
        }
        if (format is "ETSI.CAdES.detached" or "PBAD.PAdES")
        {
            var digest = Attribute(attrs, MessageDigestOid) ?? throw new InvalidDataException();
            var type = Attribute(attrs, ContentTypeOid) ?? throw new InvalidDataException();
            if (new AsnReader(type, AsnEncodingRules.DER).ReadObjectIdentifier() != DataOid ||
                !MatchesCertificate(Attribute(attrs, CmsContainer.Ess), cert, out extraPathRestrictions))
                throw new InvalidDataException();
            if (signer.DigestAlgorithm.Value == CmsContainer.Sha256 &&
                !new AsnReader(digest, AsnEncodingRules.DER).ReadOctetString().AsSpan().SequenceEqual(SHA256.HashData(cms.ContentInfo.Content)))
                throw new InvalidDataException();
        }
        var policy = Attribute(attrs, CmsContainer.SigPolicy);
        bool matches = format == "PBAD.PAdES" && dict.GetAsName(PdfName.Filter)?.GetValue() == "PBAD_PAdES" &&
            policy != null && policy.AsSpan().SequenceEqual(CmsContainer.SignaturePolicy()) &&
            signer.DigestAlgorithm.Value == CmsContainer.Sha256 &&
            signer.SignatureAlgorithm.Value is "1.2.840.113549.1.1.11" or "1.2.840.10045.4.3.2";
        string label = matches ? "AD-RB 1.3 · OID e hash conferidos, conformidade integral não verificada"
            : policy != null ? "Política declarada, conformidade não verificada" : "Sem política ICP-Brasil explícita";
        string stamp = "Ausente · hora declarada";
        bool stamped = false;
        try
        {
            if (Attribute(signer.UnsignedAttributes, CmsContainer.StampOid) is { } token)
            {
                var time = TimestampClient.VerifyToken(token, signer.GetSignature());
                stamp = $"RFC 3161 · {time:O}";
                stamped = true;
            }
        }
        catch (Exception ex) when (ex is SignException or InvalidDataException or InvalidOperationException)
        {
            // Um atributo não assinado ilegível ou ambíguo não fornece prova temporal.
            stamp = "Carimbo inválido ou confiança não comprovada";
        }
        string? date = dict.GetAsString(PdfName.M) is { } m ? PdfDate.GetW3CDate(m.ToString()) : null;
        // Confiança e revogação no instante da consulta são independentes da integridade da revisão.
        var (trust, revocation) = extraPathRestrictions
            ? ("unknown", "unknown") : CertificateStore.AssessOffline(cert, cms.Certificates);
        return new(new(name, cert.Thumbprint, true, final, revision, date, label, stamp, trust, revocation,
            LegacySha1: legacy), matches, stamped);
    }

    private static byte[]? Attribute(CryptographicAttributeObjectCollection attrs, string oid)
    {
        var attr = attrs.Cast<CryptographicAttributeObject>().SingleOrDefault(a => a.Oid.Value == oid);
        if (attr == null) return null;
        if (attr.Values.Count != 1) throw new InvalidDataException();
        return attr.Values[0].RawData;
    }

    internal static bool MatchesCertificate(byte[]? attribute, X509Certificate2 cert, out bool extraPathRestrictions)
    {
        extraPathRestrictions = false;
        if (attribute == null) return false;
        var der = new AsnReader(attribute, AsnEncodingRules.DER);
        var signing = der.ReadSequence();
        der.ThrowIfNotEmpty();
        var ids = signing.ReadSequence();
        var certId = ids.ReadSequence();
        // RFC 5035, §2. Outros identificadores e políticas podem restringir o caminho.
        // Não inferir confiança a partir da cadeia padrão quando essas restrições existem.
        extraPathRestrictions = ids.HasData || signing.HasData;
        while (ids.HasData) _ = ids.ReadSequence();
        if (signing.HasData) _ = signing.ReadSequence();
        signing.ThrowIfNotEmpty();
        string algorithm = CmsContainer.Sha256;
        if (certId.PeekTag().HasSameClassAndValue(Asn1Tag.Sequence))
        {
            var parameters = certId.ReadSequence();
            algorithm = parameters.ReadObjectIdentifier();
            if (parameters.HasData) parameters.ReadNull();
            parameters.ThrowIfNotEmpty();
        }
        var hash = algorithm switch {
            CmsContainer.Sha256 => HashAlgorithmName.SHA256,
            "2.16.840.1.101.3.4.2.2" => HashAlgorithmName.SHA384,
            "2.16.840.1.101.3.4.2.3" => HashAlgorithmName.SHA512,
            _ => throw new InvalidDataException()
        };
        if (!cert.GetCertHash(hash).AsSpan().SequenceEqual(certId.ReadOctetString())) return false;
        if (!certId.HasData) return true;
        var issuerSerial = certId.ReadSequence();
        var names = issuerSerial.ReadSequence();
        var directory = names.ReadSequence(new Asn1Tag(TagClass.ContextSpecific, 4, true));
        if (!directory.ReadEncodedValue().Span.SequenceEqual(cert.IssuerName.RawData)) return false;
        directory.ThrowIfNotEmpty();
        names.ThrowIfNotEmpty();
        var serial = issuerSerial.ReadIntegerBytes().Span;
        if ((serial[0] & 0x80) != 0) return false;
        issuerSerial.ThrowIfNotEmpty();
        certId.ThrowIfNotEmpty();
        return serial.TrimStart((byte)0).SequenceEqual(cert.SerialNumberBytes.Span.TrimStart((byte)0));
    }
}
