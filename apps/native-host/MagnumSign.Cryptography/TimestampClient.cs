using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using MagnumSign.Core;

namespace MagnumSign.Cryptography;

public static class TimestampClient
{
    private const int Limit = 256 * 1024;
    private const string TimeStamping = "1.3.6.1.5.5.7.3.8";
    public static Uri ValidateEndpoint(string value)
    {
        // O diálogo nativo exibe o endereço fornecido. Não aceite caracteres que o
        // analisador normalize ou interprete de maneira diferente do texto visível.
        if (value.Length <= 500 && value.All(c => c is >= '!' and <= '~' and not '\\') &&
            Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.IsWellFormedOriginalString()
            && uri.Scheme == "https" && uri.Port == 443 && uri.HostNameType == UriHostNameType.Dns &&
            uri.UserInfo == "" && uri.Fragment == "" && !uri.IsLoopback && uri.Host.Contains('.') &&
            !uri.Host.EndsWith('.') && !uri.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) &&
            !uri.Host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase) &&
            !uri.Host.Equals("home.arpa", StringComparison.OrdinalIgnoreCase) &&
            !uri.Host.EndsWith(".home.arpa", StringComparison.OrdinalIgnoreCase))
        {
            var authority = value.AsSpan("https://".Length);
            int end = authority.IndexOfAny('/', '?');
            if (!(end < 0 ? authority : authority[..end]).Contains('@')) return uri;
        }
        throw new SignException("TSA_URL", "Use um endereço HTTPS público de uma autoridade de carimbo, sem credenciais ou fragmentos.");
    }

    // Política conservadora baseada nos registros de uso especial IPv4 e IPv6 da IANA.
    private static readonly IPNetwork GlobalV6 = IPNetwork.Parse("2000::/3");
    private static readonly IPNetwork[] Excluded = new[]
    {
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
        "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
        "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
        "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"
    }.Select(cidr => IPNetwork.Parse(cidr)).ToArray();

    public static bool IsAllowedTimestampAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        return (address.AddressFamily == AddressFamily.InterNetwork || GlobalV6.Contains(address)) &&
            !Excluded.Any(net => net.Contains(address));
    }

    private static async ValueTask<Stream> Connect(SocketsHttpConnectionContext ctx, CancellationToken ct)
    {
        var ip = (await Dns.GetHostAddressesAsync(ctx.DnsEndPoint.Host, ct)).Where(IsAllowedTimestampAddress)
            .OrderBy(a => a.AddressFamily != AddressFamily.InterNetwork).First();
        var socket = new Socket(ip.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
        try { await socket.ConnectAsync(ip, 443, ct); return new NetworkStream(socket, ownsSocket: true); }
        catch { socket.Dispose(); throw; }
    }

    public static byte[] GetToken(string url, byte[] signature)
    {
        var uri = ValidateEndpoint(url);
        try
        {
            var request = Rfc3161TimestampRequest.CreateFromData(signature, HashAlgorithmName.SHA256,
                nonce: RandomNumberGenerator.GetBytes(20), requestSignerCertificates: true);
            using var http = new HttpClient(new SocketsHttpHandler
            {
                UseProxy = false, AllowAutoRedirect = false, UseCookies = false, ConnectCallback = Connect
            }) { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = Limit };
            using var data = new ByteArrayContent(request.Encode());
            data.Headers.ContentType = new MediaTypeHeaderValue("application/timestamp-query");
            http.DefaultRequestHeaders.Accept.ParseAdd("application/timestamp-reply");
            using var response = http.PostAsync(uri, data).GetAwaiter().GetResult();
            response.EnsureSuccessStatusCode();
            if (!string.Equals(response.Content.Headers.ContentType?.MediaType, "application/timestamp-reply",
                    StringComparison.OrdinalIgnoreCase)) throw new CryptographicException();
            var bytes = response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
            var result = request.ProcessResponse(bytes, out var consumed);
            if (consumed != bytes.Length) throw new CryptographicException();
            var time = Validate(result, signature, true);
            if ((time - DateTimeOffset.UtcNow).Duration() > TimeSpan.FromMinutes(10)) throw new CryptographicException();
            return result.AsSignedCms().Encode();
        }
        catch (Exception)
        {
            throw new SignException("TSA_FAILED", "Não foi possível obter um carimbo confiável. Confira a autoridade, a conexão e o relógio. Nenhum PDF foi liberado.");
        }
    }

    public static DateTimeOffset VerifyToken(byte[] token, byte[] signature)
    {
        try
        {
            if (!Rfc3161TimestampToken.TryDecode(token, out var decoded, out var used) || used != token.Length)
                throw new CryptographicException();
            return Validate(decoded, signature, false);
        }
        catch (Exception) { throw new SignException("TSA_INVALID", "Carimbo inválido ou confiança e revogação não comprovadas localmente."); }
    }

    private static bool StrongDigest(string? oid) => oid is
        "2.16.840.1.101.3.4.2.1" or "2.16.840.1.101.3.4.2.2" or "2.16.840.1.101.3.4.2.3";

    private static DateTimeOffset Validate(Rfc3161TimestampToken token, byte[] signature, bool online)
    {
        var cms = token.AsSignedCms();
        if (cms.SignerInfos.Count != 1 || !StrongDigest(cms.SignerInfos[0].DigestAlgorithm.Value)
            || !StrongDigest(token.TokenInfo.HashAlgorithmId.Value)
            || !token.VerifySignatureForData(signature, out var cert) || cert == null) throw new CryptographicException();
        var eku = cert.Extensions.OfType<X509EnhancedKeyUsageExtension>().SingleOrDefault();
        if (eku is not { Critical: true } || eku.EnhancedKeyUsages.Count != 1 ||
            eku.EnhancedKeyUsages[0].Value != TimeStamping) throw new CryptographicException();
        using var chain = new X509Chain();
        var policy = chain.ChainPolicy;
        policy.ApplicationPolicy.Add(new Oid(TimeStamping));
        policy.RevocationMode = online ? X509RevocationMode.Online : X509RevocationMode.Offline;
        policy.RevocationFlag = X509RevocationFlag.ExcludeRoot;
        policy.UrlRetrievalTimeout = TimeSpan.FromSeconds(5);
        policy.DisableCertificateDownloads = !online;
        policy.ExtraStore.AddRange(cms.Certificates);
        policy.VerificationTime = token.TokenInfo.Timestamp.UtcDateTime;
        if (!chain.Build(cert)) throw new CryptographicException();
        return token.TokenInfo.Timestamp;
    }
}
