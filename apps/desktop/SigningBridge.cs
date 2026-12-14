using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MagnumSign.Host;
using MagnumSign.Security;
using Microsoft.Web.WebView2.Core;

namespace MagnumSign.Desktop;

internal sealed class SigningBridge : IDisposable
{
    private sealed class Client : IDisposable
    {
        internal readonly Protocol Protocol = new(new WindowsCredentials(), new WindowsConsent());
        internal bool Busy, Closed;
        public void Dispose()
        {
            Closed = true;
            if (!Busy) Protocol.Dispose();
        }
    }

    private readonly Dictionary<Guid, Client> clients = [];
    private byte[]? verified;
    private bool disposed;
    internal bool Unsaved { get; private set; }
    internal bool Authorizing { get; private set; }

    // Os canais são locais à janela. A autorização, os limites e a verificação são os do Core.
    internal async void Receive(Form owner, CoreWebView2 web, string json)
    {
        if (disposed || json.Length > 800_000) return;
        Guid id = default;
        try
        {
            using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 14 });
            var msg = doc.RootElement;
            Guard.NoDuplicateKeys(msg);
            id = msg.GetProperty("id").GetGuid();
            if (id == Guid.Empty) return;
            switch (msg.GetProperty("kind").GetString())
            {
                case "close":
                    if (clients.Remove(id, out var old)) old.Dispose();
                    return;
                case "discard":
                    if (!Authorizing) ClearResult();
                    return;
                case "save":
                    bool saved = Save(owner, msg.GetProperty("name").GetString()!, msg.GetProperty("hash").GetString()!);
                    web.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, saved }));
                    return;
                case "request": break;
                default: return;
            }
            var body = msg.GetProperty("body");
            var action = body.GetProperty("action").GetString();
            if (!clients.TryGetValue(id, out var client))
            {
                if (clients.Count >= 3 || action != "getVersion") throw new InvalidDataException();
                clients[id] = client = new Client();
            }
            if (client.Busy || Authorizing || (Unsaved && action == "signPdf")) throw new InvalidOperationException();
            byte[] request = Encoding.UTF8.GetBytes(body.GetRawText());
            byte[]? reply = null;
            client.Busy = true;
            bool signing = action == "signPdf";
            if (signing) Authorizing = true;
            try
            {
                if (request.Length is <= 0 or > 786432) throw new InvalidDataException();
                reply = await Task.Run(() => FrameHandler.Dispatch(client.Protocol, request));
                if (disposed || client.Closed) return;
                if (signing && client.Protocol.Status == "verified")
                {
                    ClearResult();
                    verified = client.Protocol.CopyVerifiedResult();
                    Unsaved = true;
                }
                using var result = JsonDocument.Parse(reply);
                web.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, body = result.RootElement }));
            }
            finally
            {
                CryptographicOperations.ZeroMemory(request);
                if (reply != null) CryptographicOperations.ZeroMemory(reply);
                client.Busy = false;
                if (signing) Authorizing = false;
                if (client.Closed) client.Dispose();
            }
        }
        catch (Exception)
        {
            if (clients.Remove(id, out var client)) client.Dispose();
            if (disposed || owner.IsDisposed || id == Guid.Empty) return;
            try { web.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, failed = true })); }
            catch (Exception) { Dispose(); }
        }
    }

    private bool Save(Form owner, string name, string hash)
    {
        // O editor só escolhe o nome sugerido. O Windows escolhe o destino e o Core fornece os bytes.
        if (verified == null || !Guard.IsHash(hash) || Guard.Hash(verified) != hash ||
            name.Length is < 5 or > 200 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
            !name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) return false;
        using var dialog = new SaveFileDialog {
            FileName = name, Filter = "Documento PDF (*.pdf)|*.pdf", DefaultExt = "pdf",
            Title = "Salvar uma nova cópia assinada", AddExtension = true, OverwritePrompt = false,
            RestoreDirectory = true, CheckPathExists = true
        };
        while (dialog.ShowDialog(owner) == DialogResult.OK)
        {
            if (File.Exists(dialog.FileName) || !dialog.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            {
                MessageBox.Show(owner, "Escolha um nome novo com extensão .pdf. Os arquivos existentes são preservados.", owner.Text);
                continue;
            }
            using var file = new FileStream(dialog.FileName, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            file.Write(verified);
            file.Flush(true);
            Unsaved = false;
            return true;
        }
        return false;
    }

    private void ClearResult()
    {
        if (verified != null) CryptographicOperations.ZeroMemory(verified);
        verified = null;
        Unsaved = false;
    }

    public void Dispose()
    {
        disposed = true;
        foreach (var client in clients.Values) client.Dispose();
        clients.Clear();
        ClearResult();
    }
}
