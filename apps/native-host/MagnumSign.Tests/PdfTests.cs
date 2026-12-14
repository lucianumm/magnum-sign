using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;

using iText.IO.Font.Constants;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Signatures;
using MagnumSign.Core;
using MagnumSign.Pdf;
using Xunit;

namespace MagnumSign.Tests;

/// <summary>Não instala certificados nem solicita PIN. Os pares de chaves são efêmeros.</summary>
public sealed class PdfTests
{
    private static readonly StampIdentity Holder = new("Mariana de Oliveira • TESTE", null, "Teste local", false);
    private static readonly StampOptions Classic = new("classic", true, true, true, true, true, false, 1, "left", "Teste de integração", "São Paulo");
    private static readonly SignOptions First = new(1, 100, 370, 288, 90, 0, Classic, null);

    private static X509Certificate2 Issue(AsymmetricAlgorithm key, bool expired = false)
    {
        const string name = "CN=Magnum Sign TESTE LOCAL";
        var request = key switch
        {
            RSA rsa => new CertificateRequest(name, rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1),
            ECDsa ec => new CertificateRequest(name, ec, HashAlgorithmName.SHA256),
            _ => throw new NotSupportedException()
        };
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature, true));
        return request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-3), DateTimeOffset.UtcNow.AddDays(expired ? -1 : 1));
    }

    private static byte[] Document(int pages = 1, int rotation = 0, bool crop = false, bool password = false,
        bool restrict = false, int unit = 1)
    {
        using var stream = new MemoryStream();
        var writer = new WriterProperties();
        if (password)
            writer.SetStandardEncryption("12345"u8.ToArray(), "45678"u8.ToArray(), 0, EncryptionConstants.ENCRYPTION_AES_256);
        using (var pdf = new PdfDocument(new PdfWriter(stream, writer)))
        {
            var font = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
            for (int i = 0; i < pages; i++)
            {
                var page = pdf.AddNewPage(i % 2 == 1 ? PageSize.A4.Rotate() : PageSize.A4).SetRotation(rotation);
                if (crop) page.SetCropBox(new Rectangle(70, 100, 440, 500));
                if (unit != 1) page.Put(PdfName.UserUnit, new PdfNumber(unit));
                new PdfCanvas(page).BeginText().SetFontAndSize(font, 12).MoveText(100, 550)
                    .ShowText($"MAGNUM SIGN | Documento de teste local | Página {i + 1}").EndText().Release();
            }
            if (restrict)
            {
                var perms = new PdfDictionary();
                perms.Put(PdfName.DocMDP, new PdfDictionary());
                pdf.GetCatalog().Put(PdfName.Perms, perms);
            }
        }
        return stream.ToArray();
    }

    [Fact]
    public void RsaDoubleSignatureRetainsOriginalAndPreviousRevision()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var original = Document();
        var copy = original.ToArray();
        Assert.Equal(0, PdfEngine.Inspect(original).SignatureCount);
        var first = PdfEngine.Sign(original, cert, [cert], First, Holder);
        Assert.Equal(copy, original);
        Assert.True(first.AsSpan().StartsWith(copy));
        var report = Assert.Single(PdfEngine.Verify(first));
        Assert.True(report.Integrity && report.CoversWholeDocument);
        Assert.Equal(cert.Thumbprint, report.Thumbprint);
        Assert.Contains("Sem política", report.Policy);
        Assert.Equal("untrusted", report.Chain);
        Assert.Equal("unknown", report.Revocation);
        var second = PdfEngine.Sign(first, cert, [cert], First with { Y = 215, Stamp = Classic with { Model = "premium" } }, Holder);
        Assert.True(second.AsSpan().StartsWith(first));
        Assert.Equal(2, PdfEngine.Inspect(second).SignatureCount);
        var reports = PdfEngine.Verify(second);
        Assert.Equal(2, reports.Length);
        Assert.True(reports[0].Integrity && !reports[0].CoversWholeDocument);
        Assert.True(reports[1].Integrity && reports[1].CoversWholeDocument);
        Assert.NotEqual(reports[0].Name, reports[1].Name);

        // Segunda implementação criptográfica, via Bouncy Castle no iText.
        using var parsed = new PdfDocument(new PdfReader(new MemoryStream(second)));
        var util = new SignatureUtil(parsed);
        Assert.All(util.GetSignatureNames(), n => Assert.True(util.ReadSignatureData(n).VerifySignatureIntegrityAndAuthenticity()));

        SaveSample("original", original);
        SaveSample("signed", first);
        SaveSample("double", second);
    }

    [Theory]
    [InlineData(0, "classic")]
    [InlineData(90, "minimal")]
    [InlineData(180, "legal")]
    [InlineData(270, "premium")]
    public void EcdsaRotationCropAndAppearance(int angle, string model)
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var cert = Issue(key);
        var original = Document(rotation: angle, crop: true);
        bool quarter = angle % 180 != 0;
        var options = First with { Rotation = angle, Y = 175, Width = quarter ? 90 : 288, Height = quarter ? 288 : 90, Stamp = Classic with { Model = model } };
        var signed = PdfEngine.Sign(original, cert, [cert], options, Holder);
        Assert.True(Assert.Single(PdfEngine.Verify(signed)).Integrity);
        using var reader = new PdfDocument(new PdfReader(new MemoryStream(signed)));
        var widget = Assert.Single(reader.GetPage(1).GetAnnotations());
        Rectangle place = widget.GetRectangle().ToRectangle();
        Assert.Equal(options.X, place.GetX());
        Assert.Equal(options.Y, place.GetY());
        Assert.Equal(options.Width, place.GetWidth());
        Assert.Equal(options.Height, place.GetHeight());
        var appearance = widget.GetPdfObject().GetAsDictionary(PdfName.AP).GetAsStream(PdfName.N);
        Assert.NotNull(appearance.GetAsDictionary(PdfName.Resources).GetAsDictionary(PdfName.Font));
        SaveSample($"ecdsa-{angle}", signed);
    }

    [Fact]
    public void TamperingAndPostSignatureChangesAreDetected()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var signed = PdfEngine.Sign(Document(), cert, [cert], First, Holder);
        var altered = signed.ToArray();
        altered[7] = (byte)'6';
        Assert.False(Assert.Single(PdfEngine.Verify(altered)).Integrity);
        Assert.Throws<SignException>(() => PdfEngine.Sign(altered, cert, [cert], First, Holder));
        byte[] appended = [.. signed, .. "\n% teste\n"u8];
        Assert.False(Assert.Single(PdfEngine.Verify(appended)).CoversWholeDocument);
        Assert.Equal("PDF_MODIFIED", Assert.Throws<SignException>(() => PdfEngine.Inspect(appended)).Code);
    }

    [Fact]
    public void ValidatesPhysicalSizeWithUserUnitAndHandlesLargePortraitLandscapePdf()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var doc = Document(300, unit: 2);
        Assert.Equal(300, PdfEngine.Inspect(doc).PageCount);
        var signed = PdfEngine.Sign(doc, cert, [cert], First with { Page = 300, Width = 82, Height = 28 }, Holder);
        Assert.True(Assert.Single(PdfEngine.Verify(signed)).Integrity);
    }

    [Fact]
    public void RejectsCorruptionSizeEncryptionAndPermissions()
    {
        Assert.Equal("PDF_INVALID", Assert.Throws<SignException>(() => PdfEngine.Inspect("inválido"u8.ToArray())).Code);
        Assert.Equal("PDF_SIZE", Assert.Throws<SignException>(() => PdfEngine.Inspect(new byte[32 * 1024 * 1024 + 1])).Code);
        Assert.Equal("PDF_PROTECTED", Assert.Throws<SignException>(() => PdfEngine.Inspect(Document(password: true))).Code);
        Assert.Equal("PDF_RESTRICTED", Assert.Throws<SignException>(() => PdfEngine.Inspect(Document(restrict: true))).Code);
    }

    [Fact]
    public void RejectsOutOfRangePlacementAndExpiredOrPublicOnlyCertificate()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        using var expired = Issue(key, expired: true);
        using var noKey = X509CertificateLoader.LoadCertificate(cert.RawData);
        var doc = Document(crop: true);
        foreach (var invalid in new[] { First with { X = 0 }, First with { Width = 143 }, First with { Height = 0 },
            First with { Rotation = 125 }, First with { Page = 2 }, First with { Y = double.NaN } })
            Assert.Equal("PDF_POSITION", Assert.Throws<SignException>(() => PdfEngine.Sign(doc, cert, [cert], invalid, Holder)).Code);
        Assert.Equal("CERT_DATE", Assert.Throws<SignException>(() => PdfEngine.Sign(doc, expired, [expired], First, Holder)).Code);
        Assert.Equal("CERT_KEY", Assert.Throws<SignException>(() => PdfEngine.Sign(doc, noKey, [noKey], First, Holder)).Code);
    }

    [Fact]
    public void PolicyAttributeEncodingIsTestedWithoutClaimingTrustOrWritingAnIcpSample()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        // Exercita apenas o caminho de codificação do atributo, sem confiar neste certificado.
        var signed = PdfEngine.Sign(Document(), cert, [cert], First, Holder with { IcpBrasil = true });
        var report = Assert.Single(PdfEngine.Verify(signed));
        Assert.Contains("AD-RB 1.3", report.Policy);
        Assert.Contains("não verificada", report.Policy);
        Assert.True(report.Integrity);
    }

    [Fact]
    public void InvalidTimestampEndpointNeverFallsBackToUnsignedTime()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var doc = Document();
        var failure = Assert.Throws<SignException>(() => PdfEngine.Sign(doc, cert, [cert],
            First with { TsaUrl = "http://localhost/" }, Holder));
        Assert.Equal("TSA_URL", failure.Code);
        Assert.Equal(0, PdfEngine.Inspect(doc).SignatureCount);
    }

    [Fact]
    public void InvalidByteRangeAndNonZeroCmsPaddingFailClosed()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var signed = PdfEngine.Sign(Document(), cert, [cert], First, Holder);
        var range = signed.AsSpan().IndexOf("/ByteRange ["u8);
        Assert.True(range > 0);
        var changedRange = signed.ToArray();
        changedRange[range + "/ByteRange ["u8.Length] = (byte)'1';
        Assert.False(Assert.Single(PdfEngine.Verify(changedRange)).Integrity);

        // A assinatura matemática não cobre Contents. Não tolerar bytes ocultos após o DER.
        int contents = signed.AsSpan().IndexOf("/Contents <"u8);
        Assert.True(contents > 0);
        int last = contents + signed.AsSpan(contents).IndexOf((byte)'>') - 1;
        Assert.Equal((byte)'0', signed[last]);
        signed[last] = (byte)'1';
        Assert.False(Assert.Single(PdfEngine.Verify(signed)).Integrity);
        Assert.Equal("PDF_PRIOR", Assert.Throws<SignException>(() => PdfEngine.Inspect(signed)).Code);
    }

    [Fact]
    public void EcdsaPolicyCanBeDisabled()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var cert = Issue(key);
        var policy = PdfEngine.Sign(Document(), cert, [cert], First, Holder with { IcpBrasil = true });
        Assert.Contains("AD-RB 1.3", Assert.Single(PdfEngine.Verify(policy)).Policy);
        var generic = PdfEngine.Sign(Document(), cert, [cert], First with { BasicIcp = false }, Holder with { IcpBrasil = true });
        Assert.Contains("Sem política", Assert.Single(PdfEngine.Verify(generic)).Policy);
        Assert.True(generic.AsSpan().IndexOf("/ETSI.CAdES.detached"u8) > 0);
    }

    [Fact]
    public void AdRbContainsInternalPolicyHashAndRejectsDigestSubstitution()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var signed = PdfEngine.Sign(Document(), cert, [cert], First, Holder with { IcpBrasil = true });
        Assert.True(signed.AsSpan().IndexOf("/PBAD_PAdES"u8) > 0);
        Assert.True(signed.AsSpan().IndexOf("/PBAD.PAdES"u8) > 0);
        var der = CmsBytes(signed, out int start);
        var cms = new SignedCms();
        cms.Decode(der);
        var signer = cms.SignerInfos[0];
        Assert.Equal("1.2.840.113549.1.1.11", signer.SignatureAlgorithm.Value);
        var oids = signer.SignedAttributes.Cast<CryptographicAttributeObject>()
            .Select(a => a.Oid.Value).ToArray();
        Assert.Equal(4, oids.Length);
        Assert.Contains("1.2.840.113549.1.9.3", oids);
        Assert.Contains("1.2.840.113549.1.9.4", oids);
        Assert.Contains("1.2.840.113549.1.9.16.2.47", oids);
        Assert.Contains("1.2.840.113549.1.9.16.2.15", oids);
        int offset = der.AsSpan().IndexOf(Convert.FromHexString("23E4BE4B9B362172E4EBB0E72B86A133ECE5AAD843D8651C6E38A0BA3F08FC60"));
        Assert.True(offset > 0);
        signed[start + 2 * offset] = (byte)'0';
        Assert.False(Assert.Single(PdfEngine.Verify(signed)).Integrity);
        Assert.Equal("PDF_PRIOR", Assert.Throws<SignException>(() => PdfEngine.Inspect(signed)).Code);
    }

    [Fact]
    public void SigningCertificateChecksIssuerAndSerialAsWellAsTheDigest()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var cert = Issue(key);
        var der = CmsContainer.SigningCertificateV2(cert);
        Assert.True(SignatureVerifier.MatchesCertificate(der, cert, out var restricted));
        Assert.False(restricted);
        // A série é o último campo do atributo. O resumo do certificado não foi alterado.
        var wrongSerial = der.ToArray();
        wrongSerial[^1] ^= 1;
        Assert.False(SignatureVerifier.MatchesCertificate(wrongSerial, cert, out _));
        var dn = cert.IssuerName.RawData;
        int name = der.AsSpan().IndexOf(dn);
        Assert.True(name > 0);
        der[name + dn.Length - 1] ^= 1;
        Assert.False(SignatureVerifier.MatchesCertificate(der, cert, out _));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void InvalidUnsignedTimestampDoesNotSupplyProofOfTime(bool repeated)
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var signed = PdfEngine.Sign(Document(), cert, [cert], First, Holder);
        var cms = new SignedCms();
        cms.Decode(CmsBytes(signed, out int start));
        cms.SignerInfos[0].AddUnsignedAttribute(new AsnEncodedData("1.2.840.113549.1.9.16.2.14", new byte[] { 0x30, 0x00 }));
        if (repeated)
            cms.SignerInfos[0].AddUnsignedAttribute(new AsnEncodedData("1.2.840.113549.1.9.16.2.14", new byte[] { 0x30, 0x02, 0x05, 0x00 }));
        Convert.ToHexStringLower(cms.Encode()).Select(c => (byte)c).ToArray().CopyTo(signed, start);
        var report = Assert.Single(PdfEngine.Verify(signed));
        Assert.True(report.Integrity);
        Assert.Contains("Carimbo inválido", report.Timestamp);
    }

    [Fact]
    public void TimestampServiceFailurePreventsReleaseAndNeverRetries()
    {
        using var key = RSA.Create(2048);
        using var cert = Issue(key);
        var original = Document();
        var copy = original.ToArray();
        int calls = 0;
        byte[]? result = null;
        const string url = "https://tsa.invalid/";
        byte[] Unavailable(string endpoint, byte[] signature)
        {
            calls++;
            if (endpoint != url || signature.Length != 256) throw new InvalidOperationException();
            throw new SignException("TSA_FAILED", "Falha simulada no serviço de carimbo.");
        }
        var ex = Assert.Throws<SignException>(() => result = PdfEngine.SignUsing(original, cert, [cert],
            First with { TsaUrl = url }, Holder, Unavailable));
        Assert.Equal("TSA_FAILED", ex.Code);
        Assert.Equal(1, calls);
        Assert.Null(result);
        Assert.Equal(copy, original);
    }

    private static byte[] CmsBytes(byte[] pdf, out int start)
    {
        var key = "/Contents <"u8;
        int contents = pdf.AsSpan().IndexOf(key);
        Assert.True(contents > 0);
        start = contents + key.Length;
        byte[] data = Convert.FromHexString(pdf.AsSpan(start, pdf.AsSpan(start).IndexOf((byte)'>')));
        return new System.Formats.Asn1.AsnReader(data, System.Formats.Asn1.AsnEncodingRules.DER).ReadEncodedValue().ToArray();
    }

    private static void SaveSample(string name, byte[] pdf)
    {
        string? dir = Environment.GetEnvironmentVariable("MAGNUM_TEST_ARTIFACTS");
        if (!string.IsNullOrEmpty(dir)) File.WriteAllBytes(System.IO.Path.Combine(dir, name + ".pdf"), pdf);
    }
}
