using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MagnumSign.Host;

namespace MagnumSign.Protocol.Tests;

/// <summary>Memory-only framing tests. No user credentials or native dialogs.</summary>
public class NativeFramesTests
{
    private static string Origin()
    {
        using var manifest = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "extension-manifest.json")));
        byte[] hash = SHA256.HashData(manifest.RootElement.GetProperty("key").GetBytesFromBase64());
        var extensionId = new StringBuilder();
        foreach (byte b in hash.AsSpan(0, 16))
            extensionId.Append((char)('a' + (b >> 4))).Append((char)('a' + (b & 15)));
        return $"chrome-extension://{extensionId}/";
    }

    private static byte[] Header(int length)
    {
        var bytes = new byte[4];
        BinaryPrimitives.WriteInt32LittleEndian(bytes, length);
        return bytes;
    }

    private static byte[] Frame(string json)
    {
        var bytes = Encoding.UTF8.GetBytes(json);
        return [.. Header(bytes.Length), .. bytes];
    }

    private static (int ExitCode, byte[] Output) Run(byte[] input, params string[] args)
    {
        using var source = new MemoryStream(input, writable: false);
        using var target = new MemoryStream();
        int exit = FrameHandler.Run(args, source, target, () => { });
        return (exit, target.ToArray());
    }

    private static IEnumerable<JsonElement> ParseFrames(byte[] bytes)
    {
        for (int cursor = 0; cursor < bytes.Length;)
        {
            int size = BinaryPrimitives.ReadInt32LittleEndian(bytes.AsSpan(cursor, 4));
            Assert.InRange(size, 1, 1_000_000);
            cursor += 4;
            using var reply = JsonDocument.Parse(bytes.AsMemory(cursor, size));
            cursor += size;
            yield return reply.RootElement.Clone();
        }
    }

    [Fact]
    public void NativeHostMatchesExtensionContract()
    {
        using var manifest = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "core.json")));
        Assert.Equal($"chrome-extension://{manifest.RootElement.GetProperty("extensionId").GetString()}/", Origin());
        var request = Frame(JsonSerializer.Serialize(new { requestId = Guid.NewGuid(), protocolVersion = 1, action = "getVersion", payload = new { } }));
        var (exit, output) = Run(request, Origin());
        Assert.Equal(0, exit);
        var response = Assert.Single(ParseFrames(output));
        Assert.Equal(manifest.RootElement.GetProperty("version").GetString(), response.GetProperty("data").GetProperty("version").GetString());
    }

    [Fact]
    public void ReadsLengthPrefixedUtf8RecoversAfterBadMessagesAndRejectsReplays()
    {
        var id = Guid.NewGuid();
        var ping = Frame(JsonSerializer.Serialize(new { requestId = id, protocolVersion = 1, action = "ping", payload = new { } }));
        byte[] stream = [.. Frame("{"), .. Header(2), 0xff, 0xff,
            .. Frame("""{"payload":{"nome":"ação","nome":"teste"}}"""), .. ping, .. ping];
        var (exit, output) = Run(stream, Origin(), "--parent-window=0");
        Assert.Equal(0, exit);
        var frames = ParseFrames(output).ToArray();
        Assert.Equal(5, frames.Length);
        Assert.Equal("JSON", frames[0].GetProperty("errorCode").GetString());
        Assert.Equal("JSON", frames[1].GetProperty("errorCode").GetString());
        Assert.Equal("INVALID_INPUT", frames[2].GetProperty("errorCode").GetString());
        Assert.Equal(id, frames[3].GetProperty("requestId").GetGuid());
        Assert.True(frames[3].GetProperty("success").GetBoolean());
        Assert.True(frames[3].GetProperty("data").GetProperty("pong").GetBoolean());
        Assert.Equal("idle", frames[3].GetProperty("operationStatus").GetString());
        Assert.Equal("REQUEST_ID", frames[4].GetProperty("errorCode").GetString());
        Assert.False(frames[4].GetProperty("success").GetBoolean());
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(786433)]
    [InlineData(int.MaxValue)]
    public void RejectsInvalidFrameLengthsBeforeReadingContents(int length)
    {
        var (exit, output) = Run(Header(length), Origin());
        Assert.Equal(2, exit);
        Assert.Empty(output);
    }

    [Fact]
    public void PartialFrameProducesNoResponse()
    {
        var (exit, output) = Run([.. Header(50), 123, 125], Origin());
        Assert.Equal(0, exit);
        Assert.Empty(output);
    }

    [Fact]
    public void RejectsMissingForeignOrMalformedOriginAndUnexpectedArguments()
    {
        var origin = Origin();
        foreach (string[] args in new string[][] {
            [], ["chrome-extension://hjiancocgeeaojdejlandaaddpbppdmh/"], ["https://example.org/"], ["chrome-extension://invalid/"], [origin + "x"],
            [origin, "--unexpected"], [origin, "--parent-window=abc"], [origin, "--parent-window=0", "extra"],
            [origin, "--parent-window=+7"], [origin, "--parent-window=18446744073709551616"]
        })
        {
            var (exit, output) = Run(Frame("{}"), args);
            Assert.Equal(2, exit);
            Assert.Empty(output);
        }
    }
}
