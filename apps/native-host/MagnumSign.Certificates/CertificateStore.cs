using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using MagnumSign.Core;

namespace MagnumSign.Certificates;

public static class CertificateStore
{
    // SHA-256 of the certificate DER identifies the exact public credential, regardless of store location.
    internal static string Id(X509Certificate2 certificate) => certificate.GetCertHashString(HashAlgorithmName.SHA256);

    public static CertificateInfo[] List()
    {
        var result = new List<CertificateInfo>();
        VisitStores(cert =>
        {
            try
            {
                result.Add(Describe(cert, false));
            }
            catch (Exception ex) when (ex is CryptographicException or System.Formats.Asn1.AsnContentException
                                      or ArgumentException or NotSupportedException or InvalidOperationException)
            {
                // Keep an unusable entry visible without forwarding untrusted exception messages.
                result.Add(Unavailable(cert));
            }
        });
        return Distinct(result);
    }

    internal static CertificateInfo[] Distinct(IEnumerable<CertificateInfo> entries) =>
        entries.GroupBy(c => c.Id, StringComparer.Ordinal)
            .Select(group => group.OrderByDescending(c => c.HasKey).First())
            .OrderByDescending(c => c.CanSign).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
            .ThenByDescending(c => c.NotAfter).ToArray();

    private static void VisitStores(Action<X509Certificate2> visit)
    {
        int opened = 0;
        foreach (var location in new[] { StoreLocation.CurrentUser, StoreLocation.LocalMachine })
        {
            using var store = new X509Store(StoreName.My, location);
            X509Certificate2Collection certificates;
            try
            {
                store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
                certificates = store.Certificates;
                opened++;
            }
            catch (Exception ex) when (ex is CryptographicException or UnauthorizedAccessException)
            {
                continue;
            }

            try
            {
                foreach (var cert in certificates) visit(cert);
            }
            finally
            {
                foreach (var cert in certificates) cert.Dispose();
            }
        }

        if (opened == 0)
            throw new SignException("STORE_UNAVAILABLE", "O Windows não permitiu consultar os repositórios de certificados.");
    }

    /// <summary>Reopens by immutable identifier. The caller must dispose the result.</summary>
    public static X509Certificate2 Open(string id)
    {
        if (id is not { Length: 64 } || !id.All(char.IsAsciiHexDigit))
            throw new SignException("INVALID_CERTIFICATE_ID", "Seleção de certificado inválida.");

        id = id.ToUpperInvariant();
        X509Certificate2? selected = null;
        try
        {
            VisitStores(cert =>
            {
                if (Id(cert) != id || (selected != null && (selected.HasPrivateKey || !cert.HasPrivateKey))) return;
                selected?.Dispose();
                selected = new X509Certificate2(cert);
            });
            return selected ?? throw new SignException("CERTIFICATE_NOT_FOUND",
                "O certificado não está mais disponível. Confira o dispositivo e atualize a lista.");
        }
        catch
        {
            selected?.Dispose();
            throw;
        }
    }

    public static CertificateInfo Details(string id, bool online)
    {
        using var cert = Open(id);
        try { return Describe(cert, online); }
        catch (Exception ex) when (ex is CryptographicException or System.Formats.Asn1.AsnContentException
                                   or ArgumentException or NotSupportedException or InvalidOperationException)
        {
            throw new SignException("CERTIFICATE_INVALID", "Não foi possível interpretar o certificado selecionado.");
        }
    }

    /// <summary>Public certificates only, leaf first. The caller must dispose all elements.</summary>
    public static X509Certificate2[] Chain(X509Certificate2 cert, bool online, CertificateInfo? approved = null)
    {
        using var chain = Build(cert, online);
        if (chain.ChainElements.Count == 0 || !chain.ChainElements[0].Certificate.RawDataMemory.Span.SequenceEqual(cert.RawDataMemory.Span))
            throw new SignException("CHAIN_UNAVAILABLE", "Não foi possível montar a cadeia de certificação.");
        // Reavaliar o caminho efetivamente incorporado. Outra atualização do cache ou da rede
        // pode mudar a cadeia entre a revisão do titular e o acesso ao provedor.
        if (approved != null)
        {
            var (trust, revocation) = Assess(chain);
            if (!approved.CanSign || approved.Id != Id(cert) || trust != "trusted" || trust != approved.Chain ||
                revocation is not ("good" or "unknown") || revocation != approved.Revocation ||
                (approved.IcpBrasil && !CertificateRules.BrazilianRoots.Contains(Id(chain.ChainElements[^1].Certificate))))
                throw new SignException("CERTIFICATE_CHANGED", "A confiança ou revogação mudou. Revise o certificado novamente.");
        }
        return chain.ChainElements.Select(e => X509CertificateLoader.LoadCertificate(e.Certificate.RawDataMemory.Span)).ToArray();
    }

    /// <summary>Examines the current offline path of a PDF signer. Extra certificates are never trust anchors.</summary>
    public static (string Trust, string Revocation) AssessOffline(X509Certificate2 certificate, X509Certificate2Collection extraStore)
    {
        try
        {
            using var chain = Build(certificate, false, extraStore);
            return Assess(chain);
        }
        catch (CryptographicException) { return ("unknown", "unknown"); }
    }

    private static (string Trust, string Revocation) Assess(X509Chain chain)
    {
        var issues = chain.ChainStatus.Aggregate(X509ChainStatusFlags.NoError, (flags, s) => flags | s.Status);
        return CertificateRules.AssessPath(issues, chain.ChainElements.Count);
    }

    private static X509Chain Build(X509Certificate2 cert, bool online, X509Certificate2Collection? extraStore = null)
    {
        var chain = new X509Chain();
        try
        {
            var policy = chain.ChainPolicy;
            policy.VerificationFlags = X509VerificationFlags.NoFlag;
            policy.RevocationMode = online ? X509RevocationMode.Online : X509RevocationMode.Offline;
            policy.RevocationFlag = X509RevocationFlag.ExcludeRoot;
            policy.DisableCertificateDownloads = !online;
            policy.UrlRetrievalTimeout = TimeSpan.FromSeconds(5);
            if (extraStore != null) policy.ExtraStore.AddRange(extraStore);
            if (!chain.Build(cert) && chain.ChainStatus.Length == 0) throw new CryptographicException();
            return chain;
        }
        catch
        {
            chain.Dispose();
            throw;
        }
    }

    private static CertificateInfo Unavailable(X509Certificate2 cert) => new(
        Id(cert), "Certificado indisponível", null, null, null, "", "", "", cert.SerialNumber, cert.Thumbprint,
        cert.NotBefore, cert.NotAfter, "", [], [], false, "unknown", "unknown", null, "Desconhecido",
        "unavailable", false, false);

    internal static CertificateInfo Describe(X509Certificate2 cert, bool online)
    {
        var identity = CertificateIdentity.Read(cert);
        var (algorithm, supported) = CertificateRules.Algorithm(cert);
        var (purposes, allowed) = CertificateRules.Purposes(cert, identity);
        using var chain = Build(cert, online);
        var (trust, revocation) = Assess(chain);
        var count = chain.ChainElements.Count;
        var icp = trust == "trusted" && identity.SigningPolicy &&
                  CertificateRules.BrazilianRoots.Contains(Id(chain.ChainElements[count - 1].Certificate));

        // A locally trusted non-ICP CA must not grant access by copying a Brazilian policy OID.
        if (trust == "trusted" && identity.SigningPolicy && !icp) allowed = false;

        // The key association can outlive a removed token. Never call Get*PrivateKey here.
        bool hasKey = cert.HasPrivateKey;
        var provider = hasKey ? WindowsProvider.Describe(cert) : default;
        var (status, canSign) = CertificateRules.Status(DateTimeOffset.Now, cert.NotBefore, cert.NotAfter,
            supported && allowed && identity.Name.Length > 0, hasKey, trust, revocation, provider.Failure);

        return new CertificateInfo(Id(cert), identity.Name, identity.Document, identity.Company, identity.Responsible,
            CertificateIdentity.Redact(cert.GetNameInfo(X509NameType.SimpleName, true)),
            CertificateIdentity.Redact(cert.Subject), CertificateIdentity.Redact(cert.Issuer),
            cert.SerialNumber, cert.Thumbprint, cert.NotBefore, cert.NotAfter, algorithm, purposes, identity.Policies,
            hasKey, trust, revocation, provider.Name, identity.Type, status, canSign, icp);
    }

    public static SignException MapError(Exception ex)
    {
        for (Exception? error = ex; error != null; error = error.InnerException)
        {
            if (error is SignException sign) return sign;
            if (error is OperationCanceledException)
                return new("CANCELLED", "A operação foi cancelada.");
            var code = error is System.ComponentModel.Win32Exception native
                ? unchecked((uint)native.NativeErrorCode) : unchecked((uint)error.HResult);

            switch (code)
            {
                case 1223 or 0x800704C7 or 0x80090036 or 0x80100002 or 0x80100012 or 0x8010006E:
                    return new("PIN_CANCELLED", "A autenticação foi cancelada. Nenhuma nova tentativa será feita.");
                case 0x8010006B or 0x8010002A or 0x80090033:
                    return new("PIN_INVALID", "O dispositivo recusou o PIN. Verifique antes de tentar novamente.");
                case 0x8010006C:
                    return new("PIN_BLOCKED", "O PIN está bloqueado. Consulte as orientações do fabricante.");
                case 0x8010000C or 0x80100017 or 0x8010002E or 0x80100069 or 0x80090035:
                    return new("TOKEN_REMOVED", "O token ou cartão não está disponível. Reconecte-o e atualize os certificados.");
                case 0x80100065 or 0x8010001C or 0x8010001A or 0x8010000F or 0x80090008:
                    return new("PROVIDER_INCOMPATIBLE", "O dispositivo ou driver não oferece suporte a esta assinatura.");
                case 0x8010001D or 0x8010001E or 0x80090013 or 0x80090017 or 0x8009001D or 0x8009001E or 0x80090030:
                    return new("PROVIDER_UNAVAILABLE", "Provedor indisponível. Confira o serviço de cartão e o driver do dispositivo.");
                case 0x8009000D or 0x80090016 or 0x80100030 or 0x8010002C or 0x8010002D:
                    return new("NO_PRIVATE_KEY", "Chave privada indisponível. Verifique o dispositivo e a associação do certificado.");
                case 5 or 0x80070005 or 0x80090010 or 0x80100027:
                    return new("KEY_ACCESS_DENIED", "O Windows não autorizou o acesso à chave privada.");
                case 0x8010000A:
                    return new("PROVIDER_TIMEOUT", "O dispositivo não respondeu a tempo. Confira o resultado antes de tentar novamente.");
            }
        }
        return new("CRYPTO_ERROR", "O provedor não concluiu a operação criptográfica. Verifique o certificado e o dispositivo.");
    }
}
