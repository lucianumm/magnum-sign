using System.Formats.Asn1;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using MagnumSign.Core;

namespace MagnumSign.Certificates.Tests;

public class CertificateTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;

    // No store writes, persisted private keys, network access or real identities.
    private static X509Certificate2 Issue(string subject = "CN=Emissor de teste", string? policy = null,
        (string Oid, string Value)[]? san = null, string? eku = null, int bits = 2048,
        int start = -1, int end = 40, X509KeyUsageFlags usage = X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.NonRepudiation)
    {
        using var rsa = RSA.Create(bits);
        var request = new CertificateRequest(subject, rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(usage, true));
        if (eku != null)
            request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection { new(eku) }, false));
        if (policy != null)
        {
            var writer = new AsnWriter(AsnEncodingRules.DER);
            using (writer.PushSequence())
            using (writer.PushSequence()) writer.WriteObjectIdentifier(policy);
            request.CertificateExtensions.Add(new X509Extension("2.5.29.32", writer.Encode(), false));
        }
        if (san != null)
        {
            var writer = new AsnWriter(AsnEncodingRules.DER);
            using (writer.PushSequence())
            {
                writer.WriteCharacterString(UniversalTagNumber.IA5String, "test.invalid", new Asn1Tag(TagClass.ContextSpecific, 2));
                var zero = new Asn1Tag(TagClass.ContextSpecific, 0, true);
                foreach (var (oid, value) in san)
                {
                    using (writer.PushSequence(zero))
                    {
                        writer.WriteObjectIdentifier(oid);
                        using (writer.PushSequence(zero))
                        {
                            if (oid == "2.16.76.1.3.2") writer.WriteCharacterString(UniversalTagNumber.UTF8String, value);
                            else writer.WriteOctetString(Encoding.UTF8.GetBytes(value));
                        }
                    }
                }
            }
            request.CertificateExtensions.Add(new X509Extension("2.5.29.17", writer.Encode(), false));
        }
        return request.CreateSelfSigned(Now.AddDays(start), Now.AddDays(end));
    }

    [Fact]
    public void ReadsA1PolicyAndLegacyCpfFromSanWithoutConferringTrust()
    {
        using var cert = Issue("CN=Titular de testes, OU=RFB e-CPF A1", "2.16.76.1.2.1.7",
            [("2.16.76.1.3.1", "010120005299822472500000000000")], "1.3.6.1.5.5.7.3.2");
        var info = CertificateStore.Describe(cert, false);
        Assert.Equal("A1 · e-CPF", info.Type);
        Assert.Equal("CPF ***.982.247-**", info.Document);
        Assert.Equal("Titular de testes", info.Name);
        Assert.Equal("untrusted", info.Status);
        Assert.Equal("unknown", info.Revocation);
        Assert.False(info.CanSign);
        Assert.False(info.IcpBrasil);
        Assert.True(info.HasKey);
        Assert.Contains("Assinatura digital", info.Purposes);
        Assert.Contains("Autenticação de cliente", info.Purposes);
    }

    [Fact]
    public void ReadsA3AndCompanyButNeverUsesPersonalCpfOfRepresentative()
    {
        using var cert = Issue("CN=Empresa demonstrativa:11222333000181, OU=RFB e-CNPJ A3", "2.16.76.1.2.3.145",
            [("2.16.76.1.3.2", "Representante José"), ("2.16.76.1.3.3", "11222333000181"),
             ("2.16.76.1.3.4", "0101200052998224725")]);
        var info = CertificateStore.Describe(cert, false);
        Assert.Equal("A3 · e-CNPJ", info.Type);
        Assert.Equal("CNPJ **.222.333/****-**", info.Document);
        Assert.Equal("Empresa demonstrativa", info.Company);
        Assert.Equal("Representante José", info.Responsible);
        Assert.DoesNotContain("11222333000181", info.Subject);
        Assert.False(info.IcpBrasil);
    }

    [Theory]
    [InlineData("52998224725", "CPF ***.982.247-**")]
    [InlineData("11222333000181", "CNPJ **.222.333/****-**")]
    [InlineData("12ABC34501DE35", "CNPJ **.ABC.345/****-**")]
    [InlineData("00000000000", null)]
    [InlineData("11222333000182", null)]
    [InlineData("123456", null)]
    public void ReadsSubjectSerialNumberOnlyWithIcpMetadata(string serial, string? expected)
    {
        var subject = new X500DistinguishedNameBuilder();
        subject.AddCommonName("Leitura de teste");
        subject.Add(new Oid("2.5.4.5"), serial);
        using var cert = Issue(subject.Build().Name, "2.16.76.1.2.3.9");
        var info = CertificateStore.Describe(cert, false);
        Assert.Equal(expected, info.Document);
        if (expected != null) Assert.DoesNotContain(serial, info.Subject);
        using var generic = Issue(subject.Build().Name);
        Assert.Null(CertificateIdentity.Read(generic).Document);
    }

    [Fact]
    public void NoTypeOrCpfInferredFromCommercialName()
    {
        using var cert = Issue("CN=Certificado premium A3:52998224725");
        var info = CertificateStore.Describe(cert, false);
        Assert.Equal("Desconhecido", info.Type);
        Assert.Equal("Certificado premium A3", info.Name);
        Assert.Null(info.Document);
        Assert.DoesNotContain("52998224725", info.Subject);
    }

    [Fact]
    public void DoesNotEmitConflictingIdentifiers()
    {
        using var cert = Issue("CN=Certificado, SERIALNUMBER=11144477735", "2.16.76.1.2.3.8",
            [("2.16.76.1.3.1", "0101200052998224725")]);
        Assert.Null(CertificateIdentity.Read(cert).Document);
    }

    [Fact]
    public void RejectsDuplicateSanIdentity()
    {
        using var cert = Issue(san: [("2.16.76.1.3.1", "0101200052998224725"), ("2.16.76.1.3.1", "0101200052998224725")]);
        Assert.Throws<AsnContentException>(() => CertificateIdentity.Read(cert));
    }

    [Fact]
    public void FiltersWeakKeyAndIncompatiblePurposes()
    {
        using var weak = Issue(bits: 1024);
        using var sealing = Issue(policy: "2.16.76.1.2.201.1");
        using var codeSigning = Issue(eku: "1.3.6.1.5.5.7.3.3");
        using var tsa = Issue(eku: "1.3.6.1.5.5.7.3.8");
        using var enc = Issue(usage: X509KeyUsageFlags.KeyEncipherment);
        foreach (var cert in new[] { weak, sealing, codeSigning, tsa, enc })
        {
            var info = CertificateStore.Describe(cert, false);
            Assert.Equal("unsupported", info.Status);
            Assert.False(info.CanSign);
        }
    }

    [Fact]
    public void RecognizesEcdsaAndReturnsOnlyPublicCertificates()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var request = new CertificateRequest("CN=ECDSA teste", key, HashAlgorithmName.SHA256);
        using var cert = request.CreateSelfSigned(Now.AddDays(-1), Now.AddDays(1));
        Assert.Equal(("ECDSA 256", true), CertificateRules.Algorithm(cert));
        var chain = CertificateStore.Chain(cert, false);
        try
        {
            Assert.Equal(cert.RawData, chain[0].RawData);
            Assert.All(chain, c => Assert.False(c.HasPrivateKey));
        }
        finally
        {
            foreach (var element in chain) element.Dispose();
        }
    }

    [Fact]
    public void SigningChainCannotRelyOnAnObsoleteTrustDecision()
    {
        using var cert = Issue();
        var stale = CertificateStore.Describe(cert, false) with { Chain = "trusted", Revocation = "good", CanSign = true };
        var ex = Assert.Throws<SignException>(() => CertificateStore.Chain(cert, false, stale));
        Assert.Equal("CERTIFICATE_CHANGED", ex.Code);
    }

    [Fact]
    public void RemovesFormattingAndLineSeparatorsFromIssuerAndSignerText()
    {
        const string value = "Cert\u200Bifi\u202Eca\u2028do\u2029 \u2066Teste\u2069";
        Assert.Equal("Certificado Teste", CertificateIdentity.Redact(value));
    }

    [Fact]
    public void EmbeddedCertificatesCannotInstallTrustAnchors()
    {
        using var issuerKey = RSA.Create(2048);
        var issuer = new CertificateRequest("CN=AC isolada de teste", issuerKey, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        issuer.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, true, 1, true));
        issuer.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign, true));
        using var root = issuer.CreateSelfSigned(Now.AddDays(-30), Now.AddDays(30));
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=Titular de laboratório", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var leaf = request.Create(root, Now.AddDays(-15), Now.AddDays(15), RandomNumberGenerator.GetBytes(16));
        using var publicRoot = X509CertificateLoader.LoadCertificate(root.RawDataMemory.Span);
        var assessment = CertificateStore.AssessOffline(leaf, new X509Certificate2Collection(publicRoot));
        Assert.Equal("untrusted", assessment.Trust);
        Assert.Equal("unknown", assessment.Revocation);
    }

    [Fact]
    public void DeduplicatesStoresPreferringPrivateKeyAndDetectsMissingKey()
    {
        using var cert = Issue();
        using var another = Issue();
        using var publicOnly = X509CertificateLoader.LoadCertificate(cert.RawDataMemory.Span);
        var copy = CertificateStore.Describe(publicOnly, false);
        var original = CertificateStore.Describe(cert, false);
        Assert.Equal("noKey", copy.Status);
        Assert.False(copy.CanSign);
        Assert.Matches("^[0-9A-F]{64}$", original.Id);
        var unique = CertificateStore.Distinct([copy, original, CertificateStore.Describe(another, false)]);
        Assert.Equal(2, unique.Length);
        Assert.All(unique, entry => Assert.True(entry.HasKey));
    }

    [Theory]
    [InlineData(-120, -1, "expired")]
    [InlineData(1, 90, "future")]
    public void RejectsCertificatesOutsideValidity(int start, int end, string status)
    {
        using var cert = Issue(start: start, end: end);
        var info = CertificateStore.Describe(cert, false);
        Assert.Equal(status, info.Status);
        Assert.False(info.CanSign);
    }

    [Theory]
    [InlineData(X509ChainStatusFlags.NoError, 3, "trusted", "good")]
    [InlineData(X509ChainStatusFlags.NoError, 1, "trusted", "unknown")]
    [InlineData(X509ChainStatusFlags.Revoked, 3, "trusted", "revoked")]
    [InlineData(X509ChainStatusFlags.Revoked | X509ChainStatusFlags.PartialChain, 2, "untrusted", "revoked")]
    [InlineData(X509ChainStatusFlags.RevocationStatusUnknown | X509ChainStatusFlags.OfflineRevocation, 3, "trusted", "unknown")]
    [InlineData(X509ChainStatusFlags.UntrustedRoot, 4, "untrusted", "unknown")]
    [InlineData(X509ChainStatusFlags.NotSignatureValid, 3, "untrusted", "unknown")]
    [InlineData(X509ChainStatusFlags.NoError, 0, "unknown", "unknown")]
    public void SeparatesTrustAndRevocation(X509ChainStatusFlags flags, int count, string trust, string revocation)
    {
        Assert.Equal((trust, revocation), CertificateRules.AssessPath(flags, count));
    }

    [Theory]
    [InlineData("good", null, 45, "ready", true)]
    [InlineData("good", null, 10, "expiring", true)]
    [InlineData("good", "disconnected", 45, "disconnected", false)]
    [InlineData("good", "unavailable", 45, "unavailable", false)]
    [InlineData("unknown", null, 45, "unknown", true)]
    [InlineData("revoked", null, 45, "revoked", false)]
    public void DistinguishesProviderAndRevocationStates(string revocation, string? failure, int days, string status, bool canSign)
    {
        Assert.Equal((status, canSign), CertificateRules.Status(Now, Now.AddDays(-1), Now.AddDays(days),
            true, true, "trusted", revocation, failure));
    }

    [Theory]
    [InlineData(0x8010006B, "PIN_INVALID")]
    [InlineData(0x8010006C, "PIN_BLOCKED")]
    [InlineData(0x8010006E, "PIN_CANCELLED")]
    [InlineData(0x80090036, "PIN_CANCELLED")]
    [InlineData(0x80100069, "TOKEN_REMOVED")]
    [InlineData(0x8010001D, "PROVIDER_UNAVAILABLE")]
    [InlineData(0x80100065, "PROVIDER_INCOMPATIBLE")]
    [InlineData(0x80090016, "NO_PRIVATE_KEY")]
    [InlineData(0x80070005, "KEY_ACCESS_DENIED")]
    [InlineData(0x80000000, "CRYPTO_ERROR")]
    public void MapsDriverFailuresWithoutLeakingInnerMessages(uint code, string error)
    {
        var wrapped = new Exception("sensitive", new CryptographicException(unchecked((int)code)));
        var result = CertificateStore.MapError(wrapped);
        Assert.Equal(error, result.Code);
        Assert.DoesNotContain("sensitive", result.Message);
    }

    [Theory]
    [InlineData("../cert.pem")]
    [InlineData("0123456789abcdef")]
    [InlineData("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAG")]
    public void RejectsInvalidIdentifiers(string id)
    {
        Assert.Equal("INVALID_CERTIFICATE_ID", Assert.Throws<SignException>(() => CertificateStore.Open(id)).Code);
    }
}
