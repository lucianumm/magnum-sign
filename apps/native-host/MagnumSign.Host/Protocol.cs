using System.Security.Cryptography;
using System.Text.Json;
using MagnumSign.Core;
using MagnumSign.Pdf;
using MagnumSign.Validation;
using static MagnumSign.Security.Guard;

namespace MagnumSign.Host;

internal sealed record Request(int ProtocolVersion, Guid RequestId, string Action, JsonElement Payload,
    Guid? SessionId = null, DateTimeOffset? Timestamp = null);
internal sealed record Query(string Id, bool Online = false);
internal sealed record Begin(string Name, int Size, string Sha256);
internal sealed record Block(int Index, string Base64);
internal sealed record Prepare(string CertificateId, bool Online, SignOptions Options);
internal sealed record Approval(string Binding, bool Confirmed);
internal sealed record Read(int Index);
internal sealed record Empty();

internal sealed class Protocol(ICredentials credentials, IConsent consent, TimeProvider? clock = null) : IDisposable
{
    private static readonly TimeSpan ApprovalLifetime = TimeSpan.FromMinutes(3);
    private readonly TimeProvider time = clock ?? TimeProvider.System;
    private readonly HashSet<Guid> ids = [];
    private Guid? session;
    private Begin? input;
    private byte[]? original, result;
    private int offset, next, count;
    private string? binding;
    private Prepare? settings;
    private CertificateInfo? selected;
    private SignatureReport[]? reports;
    private long preparedAt;
    private DateTimeOffset expires;
    private bool ApprovalIsFresh() => time.GetUtcNow() < expires &&
        time.GetElapsedTime(preparedAt) < ApprovalLifetime;
    private bool Eligible(CertificateInfo cert)
    {
        var now = time.GetUtcNow();
        return cert.CanSign && cert.HasKey && cert.Chain == "trusted" && cert.Revocation is "good" or "unknown" &&
            now >= cert.NotBefore && now < cert.NotAfter;
    }
    public string Status { get; private set; } = "idle";

    public object Handle(Request req)
    {
        Need(req.ProtocolVersion == 1, "VERSION", "Atualize a extensão e o Magnum Sign Core.");
        Need(req.RequestId != Guid.Empty && ids.Count < 4096 && ids.Add(req.RequestId), "REQUEST_ID", "Identificador repetido ou inválido.");
        Need(req.Payload.ValueKind == JsonValueKind.Object);
        if (req.Timestamp.HasValue) Need((time.GetUtcNow() - req.Timestamp.Value).Duration() < TimeSpan.FromMinutes(5));
        T Body<T>() => req.Payload.Deserialize<T>(Json) ?? throw new JsonException();
        switch (req.Action)
        {
            case "ping": Body<Empty>(); return new { pong = true };
            case "getVersion": Body<Empty>(); return new { version = typeof(Protocol).Assembly.GetName().Version!.ToString(3), protocolVersion = 1 };
            case "getCapabilities": Body<Empty>(); return new { maxBytes = MaxInput, chunkBytes = Chunk, timestamp = true, platform = "win-x64", pkcs11 = false };
            case "listCertificates": Body<Empty>(); return credentials.List();
            case "getCertificateDetails":
            case "validateCertificate":
                var q = Body<Query>(); Need(IsHash(q.Id));
                return credentials.Details(q.Id, req.Action == "validateCertificate" && q.Online);
            case "createSigningSession":
                Need(session == null && req.SessionId == null, "BUSY", "Já existe uma operação em andamento.");
                var begin = Body<Begin>();
                Need(begin.Size is >= 8 and <= MaxInput && IsHash(begin.Sha256), "SIZE", "O PDF precisa ter até 32 MB e um resumo SHA-256.");
                CleanText(begin.Name, 200);
                Need(begin.Name.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase) && begin.Name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0);
                input = begin;
                original = new byte[begin.Size];
                session = Guid.NewGuid(); Status = "receiving";
                return new { sessionId = session, chunkBytes = Chunk };
        }
        Need(session != null && req.SessionId == session, "SESSION", "Sessão inválida ou expirada.");
        switch(req.Action)
        {
            case "appendDocumentChunk":
                var block = Body<Block>();
                Need(Status == "receiving" && block.Index == next && offset < original!.Length, "SEQUENCE", "Ordem dos fragmentos inválida.");
                int length = Math.Min(Chunk, original!.Length - offset);
                Need(block.Base64.Length == ((length + 2)/3)*4 && Convert.TryFromBase64String(block.Base64, original.AsSpan(offset,length), out var n) && n == length);
                offset += length; next++;
                if (offset == original.Length)
                {
                    if (!original.AsSpan().StartsWith("%PDF-"u8) || Hash(original) != input!.Sha256.ToUpperInvariant())
                    {
                        Dispose(); throw new SignException("DIGEST", "Arquivo inválido ou alterado na transferência.");
                    }
                    Status = "received";
                }
                return new { received = offset };
            case "preparePdf":
                Need(Status == "received");
                var p = Body<Prepare>(); Validate(p.Options); Need(IsHash(p.CertificateId));
                PdfInfo info;
                try { info = PdfEngine.Inspect(original!, p.Options); }
                catch (SignException e) when (e.Code == "PDF_POSITION")
                {
                    // Mantém o código do protocolo para parâmetros de página inválidos.
                    throw new SignException("INVALID_INPUT", e.Message);
                }
                var cert = credentials.Details(p.CertificateId, p.Online);
                Need(cert.Id.Equals(p.CertificateId, StringComparison.OrdinalIgnoreCase),
                    "CERTIFICATE_CHANGED", "O certificado retornado difere da seleção.");
                // A primeira leitura usa o cache local. Se ele não for suficiente, tente
                // completar a cadeia e consultar OCSP/LCR sem exigir que cada pessoa altere
                // uma preferência. O resultado online passa a fazer parte da aprovação e
                // é revalidado novamente antes de acessar a chave privada.
                if (!p.Online && NeedsAutomaticOnlineCheck(cert))
                {
                    p = p with { Online = true };
                    cert = credentials.Details(p.CertificateId, online: true);
                    Need(cert.Id.Equals(p.CertificateId, StringComparison.OrdinalIgnoreCase),
                        "CERTIFICATE_CHANGED", "O certificado retornado difere da seleção.");
                }
                Need(Eligible(cert), "CERTIFICATE_BLOCKED", "O certificado não atende aos requisitos de assinatura. Atualize a lista e confira os detalhes.");
                Need(!p.Options.BasicIcp || !cert.IcpBrasil || p.Options.TsaUrl != null || cert.Revocation == "good", "REVOCATION_UNKNOWN", "O Magnum Sign tentou consultar automaticamente a cadeia e a revogação, mas a autoridade certificadora não confirmou o estado. Confira a conexão e a disponibilidade dos serviços da AC. A assinatura foi interrompida.");
                count = info.SignatureCount; selected = cert; settings = p;
                preparedAt = time.GetTimestamp();
                expires = time.GetUtcNow().Add(ApprovalLifetime);
                binding = Hash(JsonSerializer.SerializeToUtf8Bytes(new { session, input, p, cert.Id, expires, nonce = RandomNumberGenerator.GetBytes(32) }, Json));
                Status = "prepared";
                return new { binding, info, certificate = cert, sha256 = input!.Sha256 };
            case "signPdf":
                var a = Body<Approval>();
                Need(Status == "prepared" && a.Confirmed && binding == a.Binding && ApprovalIsFresh(),
                    "CONSENT", "Confirmação inválida ou expirada. Revise o documento novamente.");
                binding = null;
                Status = "signing";
                try { return Sign(); } catch { Status = "failed"; throw; }
            case "validatePdfSignature":
                Body<Empty>();
                if (Status == "received") return new { reports = PdfEngine.Verify(original!) };
                Need(Status == "verified");
                return new { reports, certificate = selected, sha256 = Hash(result!), size = result!.Length };
            case "readResultChunk":
                var r = Body<Read>();
                Need(Status == "verified" && r.Index >= 0 && r.Index < (result!.Length+Chunk-1)/Chunk);
                int start = r.Index * Chunk;
                return new { r.Index, base64 = Convert.ToBase64String(result!, start, Math.Min(Chunk,result!.Length-start)) };
            case "getOperationStatus": Body<Empty>(); return new { status = Status, received = offset };
            case "cancelOperation":
            case "cleanupSession":
                Body<Empty>(); Dispose(); return new { cleared = true };
            default: throw new SignException("ACTION","Comando desconhecido.");
        }
    }

    private bool NeedsAutomaticOnlineCheck(CertificateInfo cert)
    {
        var now = time.GetUtcNow();
        return cert.HasKey && now >= cert.NotBefore && now < cert.NotAfter &&
            cert.Revocation != "revoked" && (cert.Status is "unknown" or "untrusted");
    }

    private object Sign()
    {
        using var gate = new Mutex(false, @"Local\MagnumSign-Core-Approval-v1");
        try { Need(gate.WaitOne(0), "BUSY", "Há outra assinatura em andamento neste computador."); }
        catch (AbandonedMutexException) { /* O processo anterior terminou. Não reusar seu estado. */ }
        try
        {
            var p = settings!;
            Need(consent.Confirm(input!.Name, input.Sha256, selected!, p.Options), "CANCELLED", "Assinatura cancelada.");
            Need(ApprovalIsFresh(),"EXPIRED","Confirmação expirada.");
            var cert = credentials.Details(p.CertificateId,p.Online);
            Need(Eligible(cert) && cert.Id == selected!.Id && cert.IcpBrasil == selected.IcpBrasil &&
                cert.Chain == selected.Chain && cert.Revocation == selected.Revocation, "CERTIFICATE_CHANGED", "O estado do certificado mudou. Revise a operação novamente.");
            Need(ApprovalIsFresh(),"EXPIRED","Confirmação expirada.");
            using var key = credentials.Open(cert.Id);
            Need(key.GetCertHashString(HashAlgorithmName.SHA256) == cert.Id && key.HasPrivateKey);
            var chain = credentials.Chain(key, p.Online, cert);
            byte[]? output = null;
            try
            {
                Need(ApprovalIsFresh(),"EXPIRED","Confirmação expirada.");
                output = PdfEngine.Sign(original!, key, chain, p.Options, new StampIdentity(cert.Name,cert.Document,cert.Issuer,cert.IcpBrasil));
                Need(output.Length <= MaxOutput);
                reports = ReleaseCheck.Check(original!,output,count,key.Thumbprint);
                selected = cert; result = output; Status = "verified";
                return new { verified = true };
            }
            finally
            {
                foreach(var item in chain) item.Dispose();
                if (output != null && result == null) CryptographicOperations.ZeroMemory(output);
            }
        }
        finally { gate.ReleaseMutex(); }
    }

    // A janela pode salvar outra cópia após encerrar o canal de assinatura.
    internal byte[] CopyVerifiedResult()
    {
        Need(Status == "verified" && result != null);
        return result!.ToArray();
    }

    public void Dispose()
    {
        if (original != null) CryptographicOperations.ZeroMemory(original);
        if (result != null) CryptographicOperations.ZeroMemory(result);
        session = null; original = result = null; settings = null; binding = null; selected = null;
        input = null; reports = null; next = offset = count = 0; Status = "idle";
    }
}

