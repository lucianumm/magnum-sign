using System.Collections.Frozen;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace MagnumSign.Certificates;

internal static class CertificateRules
{
    // DER SHA-256. DOC-ICP-15.03, AD-RB PAdES 1.2/1.3. These do not replace OS trust.
    internal static readonly FrozenSet<string> BrazilianRoots = new[]
    {
        "CAA53FC6091C6951887C976E378F6EF89AA6377C55D97B6475422B71ED7E9B17", // v5
        "D8478E37CE19C690CF657381E68FE600E4E1A042536830F06847E03E554C4B01", // v12
    }.ToFrozenSet(StringComparer.Ordinal);

    internal static (string Name, bool Supported) Algorithm(X509Certificate2 cert)
    {
        if (cert.PublicKey.Oid.Value == "1.2.840.113549.1.1.1")
        {
            using var rsa = cert.GetRSAPublicKey();
            if (rsa != null) return ($"RSA {rsa.KeySize}", rsa.KeySize >= 2048);
        }
        else if (cert.PublicKey.Oid.Value == "1.2.840.10045.2.1")
        {
            using var key = cert.GetECDsaPublicKey();
            if (key != null) return ($"ECDSA {key.KeySize}", key.KeySize >= 256);
        }
        return (cert.PublicKey.Oid.FriendlyName ?? cert.PublicKey.Oid.Value ?? "Desconhecido", false);
    }

    internal static (string[] Purposes, bool Allowed) Purposes(X509Certificate2 cert, CertificateIdentity identity)
    {
        var purposes = new List<string>();
        var constraints = cert.Extensions.OfType<X509BasicConstraintsExtension>().SingleOrDefault();
        var keyUsage = cert.Extensions.OfType<X509KeyUsageExtension>().SingleOrDefault()?.KeyUsages;
        var eku = cert.Extensions.OfType<X509EnhancedKeyUsageExtension>().SingleOrDefault();
        bool allowed = constraints?.CertificateAuthority != true && !identity.ExcludedPolicy;
        if (keyUsage is { } usage)
        {
            const X509KeyUsageFlags signing = X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.NonRepudiation;
            allowed &= (usage & signing) != 0 && !usage.HasFlag(X509KeyUsageFlags.KeyCertSign);
            if (usage.HasFlag(X509KeyUsageFlags.DigitalSignature)) purposes.Add("Assinatura digital");
            if (usage.HasFlag(X509KeyUsageFlags.NonRepudiation)) purposes.Add("Compromisso de conteúdo");
            if (usage.HasFlag(X509KeyUsageFlags.KeyEncipherment)) purposes.Add("Cifragem de chave");
            if (usage.HasFlag(X509KeyUsageFlags.DataEncipherment)) purposes.Add("Cifragem de dados");
            if (usage.HasFlag(X509KeyUsageFlags.KeyAgreement)) purposes.Add("Acordo de chaves");
            if (usage.HasFlag(X509KeyUsageFlags.KeyCertSign)) purposes.Add("Certificação");
            if (usage.HasFlag(X509KeyUsageFlags.CrlSign)) purposes.Add("Assinatura de LCR");
        }
        if (eku != null)
        {
            var oids = eku.EnhancedKeyUsages.Cast<Oid>().Select(oid => oid.Value!).ToArray();
            purposes.AddRange(oids.Select(oid => oid switch
            {
                "1.3.6.1.5.5.7.3.1" => "Autenticação de servidor",
                "1.3.6.1.5.5.7.3.2" => "Autenticação de cliente",
                "1.3.6.1.5.5.7.3.3" => "Assinatura de código",
                "1.3.6.1.5.5.7.3.4" => "E-mail seguro",
                "1.3.6.1.5.5.7.3.8" => "Carimbo do tempo",
                "1.3.6.1.5.5.7.3.36" or "1.3.6.1.4.1.311.10.3.12" => "Assinatura de documentos",
                "2.5.29.37.0" => "Qualquer finalidade",
                _ => oid
            }));

            // ICP-Brasil signing PCs also specify clientAuth and optionally emailProtection.
            bool documents = oids.Any(oid => oid is "2.5.29.37.0" or "1.3.6.1.5.5.7.3.36" or "1.3.6.1.4.1.311.10.3.12");
            bool brazilianUse = identity.SigningPolicy && keyUsage?.HasFlag(X509KeyUsageFlags.NonRepudiation) == true
                && oids.Any(oid => oid is "1.3.6.1.5.5.7.3.2" or "1.3.6.1.5.5.7.3.4");
            allowed &= (documents || brazilianUse) && !oids.Contains("1.3.6.1.5.5.7.3.8");
        }
        return (purposes.ToArray(), allowed);
    }

    internal static (string Trust, string Revocation) AssessPath(X509ChainStatusFlags flags, int elements)
    {
        const X509ChainStatusFlags unknown = X509ChainStatusFlags.RevocationStatusUnknown | X509ChainStatusFlags.OfflineRevocation;
        bool revoked = flags.HasFlag(X509ChainStatusFlags.Revoked);
        var pathIssues = flags & ~(unknown | X509ChainStatusFlags.Revoked);
        string trust = elements == 0 ? "unknown" : pathIssues == X509ChainStatusFlags.NoError ? "trusted" : "untrusted";
        bool checkedChain = elements > 1 && trust == "trusted" && (flags & unknown) == 0;
        return (trust, revoked ? "revoked" : checkedChain ? "good" : "unknown");
    }

    internal static (string Status, bool CanSign) Status(DateTimeOffset now, DateTimeOffset notBefore,
        DateTimeOffset notAfter, bool supported, bool hasKey, string trust, string revocation, string? providerFailure)
    {
        if (revocation == "revoked") return ("revoked", false);
        if (now < notBefore) return ("future", false);
        if (now >= notAfter) return ("expired", false);
        if (!hasKey) return ("noKey", false);
        if (!supported) return ("unsupported", false);
        if (providerFailure != null) return (providerFailure, false);
        if (trust != "trusted") return ("untrusted", false);
        if (revocation != "good") return ("unknown", true);
        return (notAfter - now <= TimeSpan.FromDays(30) ? "expiring" : "ready", true);
    }
}
