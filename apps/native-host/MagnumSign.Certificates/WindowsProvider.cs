using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Text;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]

namespace MagnumSign.Certificates;

/// <summary>Reads public provider metadata. Never acquires a key or opens a token session.</summary>
internal static class WindowsProvider
{
    private const uint KeyProvInfo = 2;
    private const uint NoReaders = 0x8010002e;
    private const uint StateEmpty = 0x10;

    [DllImport("crypt32.dll")]
    private static extern bool CertGetCertificateContextProperty(nint cert, uint property, nint buffer, ref uint length);

    [DllImport("ncrypt.dll")]
    private static extern int NCryptEnumStorageProviders(out int count, out nint entries, int flags);

    [DllImport("ncrypt.dll")]
    private static extern int NCryptFreeBuffer(nint buffer);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CryptEnumProviders(uint index, nint reserved, uint flags, out uint type, StringBuilder name, ref uint length);

    [DllImport("winscard.dll")]
    private static extern uint SCardEstablishContext(uint scope, nint reserved1, nint reserved2, out nuint context);

    [DllImport("winscard.dll")]
    private static extern uint SCardReleaseContext(nuint context);

    [DllImport("winscard.dll", CharSet = CharSet.Unicode)]
    private static extern uint SCardListReaders(nuint context, nint groups, [Out] char[]? readers, ref uint length);

    [DllImport("winscard.dll", CharSet = CharSet.Unicode)]
    private static extern uint SCardGetStatusChange(nuint context, uint timeout, ref ReaderState reader, uint count);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ReaderState
    {
        public string Reader;
        public nint UserData;
        public uint CurrentState, EventState, AtrLength;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 36)]
        public byte[] Atr;
    }

    internal static (string? Name, string? Failure) Describe(X509Certificate2 cert)
    {
        uint length = 0;
        nint buffer = 0;
        try
        {
            // CERT_KEY_PROV_INFO contains pointers *into the returned allocation*. Keep it fixed.
            if (!CertGetCertificateContextProperty(cert.Handle, KeyProvInfo, 0, ref length)
                || length < 2 * nint.Size + 4 || length > 65536) return default;
            buffer = Marshal.AllocHGlobal((int)length);
            if (!CertGetCertificateContextProperty(cert.Handle, KeyProvInfo, buffer, ref length)) return default;
            var address = Marshal.ReadIntPtr(buffer, nint.Size);
            long offset = address - buffer;
            if (offset < 0 || offset > length - 2 || (offset & 1) != 0) return default;
            var max = (int)((length - offset) / 2);
            int size = 0;
            while (size < max && Marshal.ReadInt16(address, 2 * size) != 0) size++;
            if (size == 0 || size == max || size > 512) return default;
            var name = Marshal.PtrToStringUni(address, size);
            var type = unchecked((uint)Marshal.ReadInt32(buffer, 2 * nint.Size));
            var registered = type == 0 ? HasKsp(name) : HasCsp(name, type);
            string? failure = registered == false ? "unavailable" : null;

            // Generic Microsoft smart-card drivers use PC/SC. A reader with a card is not
            // proof that it holds this credential, so only report a definitive absence.
            if (failure == null && name is "Microsoft Smart Card Key Storage Provider" or "Microsoft Base Smart Card Crypto Provider")
                failure = CardFailure();
            return (CertificateIdentity.Redact(name), failure);
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
            return default;
        }
        finally
        {
            if (buffer != 0) Marshal.FreeHGlobal(buffer);
            GC.KeepAlive(cert);
        }
    }

    internal static bool? HasKsp(string name)
    {
        if (NCryptEnumStorageProviders(out var count, out var entries, 0) != 0) return null;
        try
        {
            // NCryptProviderName is two consecutive pointers (name and comment).
            for (int i = 0; i < count; i++)
            {
                var address = Marshal.ReadIntPtr(entries, i * 2 * nint.Size);
                if (string.Equals(name, Marshal.PtrToStringUni(address), StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }
        finally { NCryptFreeBuffer(entries); }
    }

    internal static bool? HasCsp(string name, uint type)
    {
        var provider = new StringBuilder(512);
        for (uint i = 0; i < 1024; i++)
        {
            uint bytes = (uint)provider.Capacity * 2;
            if (!CryptEnumProviders(i, 0, 0, out var providerType, provider, ref bytes))
                return Marshal.GetLastPInvokeError() == 259 /* ERROR_NO_MORE_ITEMS */ ? false : null;
            if (type == providerType && name.Equals(provider.ToString(), StringComparison.OrdinalIgnoreCase)) return true;
        }
        return null;
    }

    private static string? CardFailure()
    {
        if (SCardEstablishContext(0, 0, 0, out var context) != 0) return "unavailable";
        try
        {
            uint size = 0;
            var code = SCardListReaders(context, 0, null, ref size);
            if (code == NoReaders) return "disconnected";
            if (code != 0 || size > 65536) return null;
            var readers = new char[size];
            if (SCardListReaders(context, 0, readers, ref size) != 0) return null;
            foreach (var reader in new string(readers).Split('\0', StringSplitOptions.RemoveEmptyEntries))
            {
                var state = new ReaderState { Reader = reader, Atr = new byte[36] };
                if (SCardGetStatusChange(context, 0, ref state, 1) != 0 || (state.EventState & StateEmpty) == 0)
                    return null;
            }
            return "disconnected";
        }
        finally { SCardReleaseContext(context); }
    }
}
