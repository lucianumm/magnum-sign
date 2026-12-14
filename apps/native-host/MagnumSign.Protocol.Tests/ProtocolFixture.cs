using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using iText.Kernel.Pdf;
using MagnumSign.Core;
using MagnumSign.Host;
using MagnumSign.Security;

namespace MagnumSign.Protocol.Tests;

/// <summary>
/// Test-only source. No user certificates, store writes, dialogs or network.
/// Only provider eligibility is synthetic. The PDF and signature are real.
/// </summary>
internal sealed class EphemeralCredentials : ICredentials, IDisposable
{
    private readonly X509Certificate2 certificate = Issue();
    internal int KeyAcquisitions { get; private set; }
    internal bool LastOnline { get; private set; }
    internal bool Eligible { get; set; } = true;
    internal string Revocation { get; set; } = "good";
    internal bool SimulatedIcpPolicy { get; set; }
    internal bool SubstituteKey { get; set; }
    internal string Id => certificate.GetCertHashString(HashAlgorithmName.SHA256);
    internal string Thumbprint => certificate.Thumbprint;

    private static X509Certificate2 Issue()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var request = new CertificateRequest("CN=Teste efêmero", key, HashAlgorithmName.SHA256);
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature, true));
        return request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
    }

    public CertificateInfo[] List() => [Details(Id, false)];

    public CertificateInfo Details(string id, bool online)
    {
        if (id != Id) throw new SignException("CERTIFICATE_NOT_FOUND", "Identificador desconhecido.");
        LastOnline = online;
        return new CertificateInfo(Id, "Teste efêmero", null, null, null, "Teste efêmero",
            certificate.Subject, certificate.Issuer, certificate.SerialNumber, Thumbprint,
            certificate.NotBefore, certificate.NotAfter, "ECDSA 256", ["Assinatura digital"], [],
            true, "trusted", Revocation, "Teste em memória", "Desconhecido", Eligible ? "ready" : "revoked",
            Eligible, SimulatedIcpPolicy);
    }

    public X509Certificate2 Open(string id)
    {
        Assert.Equal(Id, id);
        KeyAcquisitions++;
        return SubstituteKey ? Issue() : new X509Certificate2(certificate);
    }

    public X509Certificate2[] Chain(X509Certificate2 leaf, bool online, CertificateInfo approved)
    {
        Assert.Equal(Id, approved.Id);
        Assert.Equal(Id, leaf.GetCertHashString(HashAlgorithmName.SHA256));
        return [X509CertificateLoader.LoadCertificate(leaf.RawDataMemory.Span)];
    }

    public void Dispose() => certificate.Dispose();
}

internal sealed class ConsentRecorder : IConsent
{
    internal bool Authorize { get; set; }
    internal Action? DuringPrompt { get; set; }
    internal List<(string File, string Digest, string Certificate, SignOptions Options)> Requests { get; } = [];
    public bool Confirm(string file, string digest, CertificateInfo certificate, SignOptions options)
    {
        Requests.Add((file, digest, certificate.Id, options));
        DuringPrompt?.Invoke();
        return Authorize;
    }
}

internal sealed class ProtocolFixture : IDisposable
{
    internal static readonly SignOptions Options = new(1, 110, 240, 280, 90, 0,
        new("classic", true, true, true, true, true, false, 1, "left", "Revisão de teste", "São Paulo"), null, false);

    internal EphemeralCredentials Credentials { get; } = new();
    internal ConsentRecorder Consent { get; } = new();
    internal MagnumSign.Host.Protocol Channel { get; }
    internal Guid? Session { get; private set; }

    internal ProtocolFixture(TimeProvider? clock = null) => Channel = new(Credentials, Consent, clock);

    internal static byte[] TestDocument(bool severalChunks = false)
    {
        using var stream = new MemoryStream();
        using (var pdf = new PdfDocument(new PdfWriter(stream)))
        {
            var page = pdf.AddNewPage();
            if (severalChunks)
            {
                var content = page.NewContentStreamAfter();
                content.SetCompressionLevel(CompressionConstants.NO_COMPRESSION);
                content.SetData(System.Text.Encoding.ASCII.GetBytes(string.Concat(Enumerable.Repeat("% teste local\n", 65000))));
            }
        }
        return stream.ToArray();
    }

    internal Request Message(string action, object? payload = null) =>
        new(1, Guid.NewGuid(), action, JsonSerializer.SerializeToElement(payload ?? new { }, Guard.Json), Session, DateTimeOffset.UtcNow);

    internal JsonElement Call(string action, object? payload = null) =>
        JsonSerializer.SerializeToElement(Channel.Handle(Message(action, payload)), Guard.Json);

    internal static void Error(string code, Action operation)
    {
        var ex = Assert.Throws<SignException>(operation);
        Assert.Equal(code, ex.Code);
    }

    internal Guid BeginSession(byte[] pdf, string? digest = null, string file = "contrato.pdf")
    {
        var start = Call("createSigningSession", new Begin(file, pdf.Length, digest ?? Guard.Hash(pdf)));
        Assert.Equal(Guard.Chunk, start.GetProperty("chunkBytes").GetInt32());
        Session = start.GetProperty("sessionId").GetGuid();
        return Session.Value;
    }

    internal void Upload(byte[] pdf)
    {
        BeginSession(pdf);
        Assert.Equal("receiving", Channel.Status);
        int index = 0;
        foreach (var chunk in pdf.Chunk(Guard.Chunk))
        {
            var block = Call("appendDocumentChunk", new Block(index++, Convert.ToBase64String(chunk)));
            Assert.Equal(Math.Min(index * Guard.Chunk, pdf.Length), block.GetProperty("received").GetInt32());
        }
        Assert.Equal("received", Channel.Status);
    }

    internal JsonElement PrepareDocument(SignOptions? options = null) =>
        Call("preparePdf", new Prepare(Credentials.Id, false, options ?? Options));

    internal string Binding(SignOptions? options = null)
    {
        var prepared = PrepareDocument(options);
        Assert.Equal("prepared", Channel.Status);
        return prepared.GetProperty("binding").GetString()!;
    }

    internal void Approve(string binding)
    {
        Consent.Authorize = true;
        Assert.True(Call("signPdf", new Approval(binding, true)).GetProperty("verified").GetBoolean());
        Assert.Equal("verified", Channel.Status);
    }

    internal byte[] DownloadVerified(int signatureCount = 1)
    {
        var validation = Call("validatePdfSignature");
        var reports = validation.GetProperty("reports").Deserialize<SignatureReport[]>(Guard.Json)!;
        Assert.Equal(signatureCount, reports.Length);
        Assert.All(reports, report => Assert.True(report.Integrity));
        Assert.Single(reports, report => report.CoversWholeDocument);
        Assert.Equal(Credentials.Thumbprint, reports[^1].Thumbprint);
        Assert.Equal(Credentials.Id, validation.GetProperty("certificate").GetProperty("id").GetString());
        var size = validation.GetProperty("size").GetInt32();
        using var output = new MemoryStream();
        for (int i = 0; output.Length < size; i++)
        {
            var part = Call("readResultChunk", new Read(i));
            Assert.Equal(i, part.GetProperty("index").GetInt32());
            var bytes = part.GetProperty("base64").GetBytesFromBase64();
            Assert.Equal(Math.Min(Guard.Chunk, size - output.Length), bytes.Length);
            output.Write(bytes);
        }
        var result = output.ToArray();
        Assert.Equal(validation.GetProperty("sha256").GetString(), Guard.Hash(result));
        return result;
    }

    internal void Clear(string command = "cleanupSession")
    {
        Assert.True(Call(command).GetProperty("cleared").GetBoolean());
        Session = null;
        Assert.Equal("idle", Channel.Status);
    }

    public void Dispose()
    {
        Channel.Dispose();
        Credentials.Dispose();
    }
}
