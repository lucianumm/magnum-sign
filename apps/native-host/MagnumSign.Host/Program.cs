using System.Buffers.Binary;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Unicode;
using MagnumSign.Certificates;
using MagnumSign.Core;
using MagnumSign.Host;
using static MagnumSign.Security.Guard;

using var stdin = Console.OpenStandardInput();
using var stdout = Console.OpenStandardOutput();
Console.SetOut(TextWriter.Null);
using var watch = new Timer(_ => Environment.Exit(3), null, TimeSpan.FromMinutes(5), Timeout.InfiniteTimeSpan);
return FrameHandler.Run(args, stdin, stdout, () => watch.Change(TimeSpan.FromMinutes(5), Timeout.InfiniteTimeSpan));

namespace MagnumSign.Host
{
    internal static class FrameHandler
    {
        private const string Origin = "chrome-extension://dkjhpbkpaheohnigmlkplbbgdpcjjamh/";
        private const string ParentArgument = "--parent-window=";

        private static bool Authorized(string[] arguments)
        {
            if (arguments.Length is < 1 or > 2 || arguments[0] != Origin) return false;
            return arguments.Length == 1 ||
                (arguments[1].StartsWith(ParentArgument, StringComparison.Ordinal) &&
                 ulong.TryParse(arguments[1].AsSpan(ParentArgument.Length), NumberStyles.None, CultureInfo.InvariantCulture, out _));
        }

        internal static int Run(string[] arguments, Stream input, Stream output, Action resetWatchdog)
        {
            if (!Authorized(arguments)) return 2;
            using var protocol = new Protocol(new WindowsCredentials(), new WindowsConsent());
            var header = new byte[4];
            try
            {
                while (true)
                {
                    resetWatchdog();
                    input.ReadExactly(header);
                    int size = BinaryPrimitives.ReadInt32LittleEndian(header);
                    if (size is <= 0 or > 786432) return 2;

                    var bytes = new byte[size];
                    byte[] response;
                    try
                    {
                        input.ReadExactly(bytes);
                        response = Dispatch(protocol, bytes);
                    }
                    finally { CryptographicOperations.ZeroMemory(bytes); }

                    try
                    {
                        BinaryPrimitives.WriteInt32LittleEndian(header, response.Length);
                        output.Write(header);
                        output.Write(response);
                        output.Flush();
                    }
                    finally { CryptographicOperations.ZeroMemory(response); }
                }
            }
            catch (IOException) { return 0; }
        }

        internal static byte[] Dispatch(Protocol protocol, byte[] bytes)
        {
            Guid? requestId = null;
            byte[] Reply(object? data, SignException? error = null) =>
                JsonSerializer.SerializeToUtf8Bytes(new
                {
                    requestId, success = error == null, data, error = error?.Message, errorCode = error?.Code,
                    operationStatus = protocol.Status
                }, Json);
            try
            {
                if (!Utf8.IsValid(bytes)) throw new JsonException();
                using var doc = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 12 });
                NoDuplicateKeys(doc.RootElement);
                var request = doc.RootElement.Deserialize<Request>(Json) ?? throw new JsonException();
                requestId = request.RequestId;
                var response = Reply(protocol.Handle(request));
                if (response.Length <= 1_000_000) return response;
                CryptographicOperations.ZeroMemory(response);
                return Reply(null, new("RESPONSE_SIZE", "Resposta excede o limite do canal nativo."));
            }
            catch (JsonException) { return Reply(null, new("JSON", "Mensagem incompatível com o protocolo.")); }
            catch (Exception e) { return Reply(null, CertificateStore.MapError(e)); }
        }
    }
}
