using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using MagnumSign.Core;
using MagnumSign.Certificates;

namespace MagnumSign.Host;

internal interface ICredentials
{
    CertificateInfo[] List();
    CertificateInfo Details(string id, bool online);
    X509Certificate2 Open(string id);
    X509Certificate2[] Chain(X509Certificate2 certificate, bool online, CertificateInfo approved);
}

internal sealed class WindowsCredentials : ICredentials
{
    public CertificateInfo[] List() => CertificateStore.List();
    public CertificateInfo Details(string id, bool online) => CertificateStore.Details(id, online);
    public X509Certificate2 Open(string id) => CertificateStore.Open(id);
    public X509Certificate2[] Chain(X509Certificate2 certificate, bool online, CertificateInfo approved) =>
        CertificateStore.Chain(certificate, online, approved);
}

internal interface IConsent
{
    bool Confirm(string file, string digest, CertificateInfo certificate, SignOptions options);
}

internal sealed partial class WindowsConsent : IConsent
{
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    [LibraryImport("user32.dll", EntryPoint = "MessageBoxW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MessageBox(nint owner, string text, string title, uint flags);

    public bool Confirm(string file, string digest, CertificateInfo certificate, SignOptions options)
    {
        string mode = options.TsaUrl != null ? "PAdES + RFC 3161\n" + options.TsaUrl :
            options.BasicIcp && certificate.IcpBrasil ? "PAdES · AD-RB 1.3" : "PAdES · ETSI";
        string warning = certificate.Revocation != "good" ? "A revogação não pôde ser confirmada.\n" : "";
        string reason = options.Stamp.Reason.Length == 0 ? "" : $"\nMotivo · {options.Stamp.Reason}";
        string location = options.Stamp.Location.Length == 0 ? "" : $"\nLocal · {options.Stamp.Location}";
        string text = $"Autoriza a assinatura digital deste PDF?\n\n{file}\nSHA-256\n{digest[..32]}\n{digest[32..]}\n\n" +
            $"{certificate.Name}\n{certificate.Issuer} · Série {certificate.Serial}\n{warning}\n" +
            $"Página {options.Page} · {options.Stamp.Model} · {options.Rotation}°\n" +
            $"Posição ({options.X:F2}, {options.Y:F2}) · {options.Width:F2} × {options.Height:F2}\n" +
            $"{mode}{reason}{location}\n\nConfirme apenas se iniciou esta operação.";
        // MB_YESNO, MB_ICONQUESTION, MB_DEFBUTTON2, MB_SETFOREGROUND, MB_TOPMOST
        return MessageBox(0, text, "Magnum Sign Core | Autorizar assinatura", 0x50124) == 6;
    }
}
