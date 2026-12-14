using BcCms = Org.BouncyCastle.Asn1.Cms;
using Org.BouncyCastle.Asn1;
using AlgorithmIdentifier = Org.BouncyCastle.Asn1.X509.AlgorithmIdentifier;
using System.Formats.Asn1;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using iText.Kernel.Pdf;
using iText.Signatures;
using MagnumSign.Core;

namespace MagnumSign.Pdf;

/// <summary>
/// O iText entrega o fluxo de ByteRange ao SignedCms. O provedor assina os atributos CMS,
/// que contêm o hash do fluxo. A chave privada nunca é serializada pelo processo.
/// </summary>
internal sealed class CmsContainer(X509Certificate2 certificate, X509Certificate2[] chain,
    bool basicIcp, string? tsaUrl, Func<string, byte[], byte[]> requestTimestamp) : IExternalSignatureContainer
{
    internal const string Sha256 = "2.16.840.1.101.3.4.2.1";
    internal const string Ess = "1.2.840.113549.1.9.16.2.47";
    internal const string SigPolicy = "1.2.840.113549.1.9.16.2.15";
    internal const string StampOid = "1.2.840.113549.1.9.16.2.14";
    internal const string PolicyOid = "2.16.76.1.7.1.11.1.3";
    internal const string PolicyFile = "PA_PAdES_AD_RB_v1_3.der";
    private const string PolicySha256 = "23DA544AEF71F7A75DC85FA6E17A83875741E4BAEF41EC178258A5C86ACE54DD";
    private static readonly Lazy<byte[]> PolicyHash = new(ReadPolicyHash);

    public void ModifySigningDictionary(PdfDictionary dict)
    {
        dict.Put(PdfName.Type, PdfName.Sig);
        dict.Put(PdfName.Filter, new PdfName(basicIcp ? "PBAD_PAdES" : "Adobe.PPKLite"));
        dict.Put(PdfName.SubFilter, new PdfName(basicIcp ? "PBAD.PAdES" : "ETSI.CAdES.detached"));
    }

    public byte[] Sign(Stream data)
    {
        using var stream = new MemoryStream();
        data.CopyTo(stream);
        var cms = new SignedCms(new ContentInfo(stream.ToArray()), detached: true);
        var signer = new CmsSigner(SubjectIdentifierType.IssuerAndSerialNumber, certificate)
        {
            IncludeOption = X509IncludeOption.EndCertOnly,
            DigestAlgorithm = new Oid(Sha256)
        };
        // Somente certificados públicos da cadeia já resolvida no host. Sem AIA aqui.
        foreach (var extra in chain.Skip(1))
            if (!extra.SubjectName.RawData.AsSpan().SequenceEqual(extra.IssuerName.RawData))
                signer.Certificates.Add(extra);
        signer.SignedAttributes.Add(new AsnEncodedData(Ess, SigningCertificateV2(certificate)));
        if (basicIcp)
        {
            if (DateTimeOffset.UtcNow < new DateTimeOffset(2025, 7, 23, 0, 0, 0, TimeSpan.Zero) ||
                DateTimeOffset.UtcNow >= new DateTimeOffset(2037, 10, 22, 0, 0, 0, TimeSpan.Zero))
                throw new SignException("POLICY_DATE", "A política AD-RB 1.3 está fora do período de assinatura.");
            signer.SignedAttributes.Add(new AsnEncodedData(SigPolicy, SignaturePolicy()));
        }

        // silent:false permite que o próprio KSP/CSP solicite autenticação.
        cms.ComputeSignature(signer, silent: false);
        if (!string.IsNullOrEmpty(tsaUrl))
        {
            var info = cms.SignerInfos[0];
            var token = requestTimestamp(tsaUrl, info.GetSignature());
            info.AddUnsignedAttribute(new AsnEncodedData(StampOid, token));
        }
        var encoded = cms.Encode();
        return basicIcp ? EncodePolicyAlgorithm(encoded) : encoded;
    }

    // O SignedCms codifica RSA PKCS#1 v1.5 como rsaEncryption + digest SHA-256 separado.
    // A PA-AD-RB 1.3 especifica o identificador combinado sha256WithRSAEncryption.
    // Codificamos esse mesmo mecanismo sem tocar nos atributos autenticados nem na assinatura.
    private static byte[] EncodePolicyAlgorithm(byte[] encoded)
    {
        var envelope = BcCms.ContentInfo.GetInstance(Asn1Object.FromByteArray(encoded));
        var payload = BcCms.SignedData.GetInstance(envelope.Content);
        var info = BcCms.SignerInfo.GetInstance(payload.SignerInfos[0]);
        if (info.SignatureAlgorithm.Algorithm.Id != "1.2.840.113549.1.1.1" ||
            info.DigestAlgorithm.Algorithm.Id != Sha256) return encoded;
        var algorithm = new AlgorithmIdentifier(new DerObjectIdentifier("1.2.840.113549.1.1.11"), DerNull.Instance);
        var signer = new BcCms.SignerInfo(info.SignerID, info.DigestAlgorithm, info.SignedAttrs,
            algorithm, info.Signature, info.UnsignedAttrs);
        var result = new BcCms.SignedData(payload.DigestAlgorithms, payload.EncapContentInfo,
            payload.Certificates, payload.CRLs, new DerSet(signer));
        return new BcCms.ContentInfo(envelope.ContentType, result).GetDerEncoded();
    }

    internal static byte[] SigningCertificateV2(X509Certificate2 certificate)
    {
        var writer = new AsnWriter(AsnEncodingRules.DER);
        using (writer.PushSequence()) // SigningCertificateV2
        using (writer.PushSequence()) // certs
        using (writer.PushSequence()) // ESSCertIDv2. hashAlgorithm DEFAULT SHA-256 é omitido.
        {
            writer.WriteOctetString(SHA256.HashData(certificate.RawData));
            using (writer.PushSequence()) // IssuerSerial
            {
                using (writer.PushSequence()) // GeneralNames
                using (writer.PushSequence(new Asn1Tag(TagClass.ContextSpecific, 4, true)))
                    writer.WriteEncodedValue(certificate.IssuerName.RawData);
                writer.WriteIntegerUnsigned(certificate.SerialNumberBytes.Span);
            }
        }
        return writer.Encode();
    }

    internal static byte[] SignaturePolicy()
    {
        var writer = new AsnWriter(AsnEncodingRules.DER);
        using (writer.PushSequence())
        {
            writer.WriteObjectIdentifier(PolicyOid);
            using (writer.PushSequence())
            {
                using (writer.PushSequence()) writer.WriteObjectIdentifier(Sha256);
                writer.WriteOctetString(PolicyHash.Value);
            }
            using (writer.PushSequence())
            using (writer.PushSequence())
            {
                writer.WriteObjectIdentifier("1.2.840.113549.1.9.16.5.1");
                // Identificador do artefato na LPA. O aplicativo não acessa essa URL.
                writer.WriteCharacterString(UniversalTagNumber.IA5String, $"http://politicas.icpbrasil.gov.br/{PolicyFile}");
            }
        }
        return writer.Encode();
    }

    private static byte[] ReadPolicyHash()
    {
        using var resource = typeof(CmsContainer).Assembly.GetManifestResourceStream(PolicyFile)!;
        using var copy = new MemoryStream();
        resource.CopyTo(copy);
        byte[] der = copy.ToArray();
        if (Convert.ToHexString(SHA256.HashData(der)) != PolicySha256) throw InvalidPolicy();
        var policy = new AsnReader(der, AsnEncodingRules.DER).ReadSequence();
        var algorithm = policy.ReadEncodedValue();
        var info = policy.ReadEncodedValue();
        byte[] digest = policy.ReadOctetString();
        policy.ThrowIfNotEmpty();

        // DOC-ICP-15.03, anexo 1, nota 2. Usar o hash interno da PA e não o do arquivo DER.
        if (new AsnReader(algorithm, AsnEncodingRules.DER).ReadSequence().ReadObjectIdentifier() != Sha256 ||
            new AsnReader(info, AsnEncodingRules.DER).ReadSequence().ReadObjectIdentifier() != PolicyOid)
            throw InvalidPolicy();
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(algorithm.Span);
        hash.AppendData(info.Span);
        if (!CryptographicOperations.FixedTimeEquals(hash.GetHashAndReset(), digest)) throw InvalidPolicy();
        return digest;
    }

    private static SignException InvalidPolicy() => new("POLICY_INVALID", "Falha na integridade do artefato AD-RB.");
}
