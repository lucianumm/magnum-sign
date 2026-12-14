using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using MagnumSign.Core;
using MagnumSign.Cryptography;

namespace MagnumSign.Security;

public static class Guard
{
    public const int Chunk = 384 * 1024, MaxInput = 32 * 1024 * 1024, MaxOutput = 40 * 1024 * 1024;
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false, MaxDepth = 12, UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectNullableAnnotations = true, RespectRequiredConstructorParameters = true,
        NumberHandling = JsonNumberHandling.Strict
    };
    public static void Need(bool valid, string code = "INVALID_INPUT", string message = "Dados da operação inválidos.")
    {
        if (!valid) throw new SignException(code, message);
    }
    public static string Hash(byte[] data) => Convert.ToHexString(SHA256.HashData(data));
    public static bool IsHash(string? value) => value?.Length == 64 && value.All(char.IsAsciiHexDigit);
    public static void CleanText(string s, int size) => Need(s.Length <= size && !s.Any(char.IsControl) &&
        !Regex.IsMatch(s, @"[\p{Cf}\p{Zl}\p{Zp}]"));
    public static void Validate(SignOptions options)
    {
        var s = options.Stamp;
        Need(options.Page is >= 1 and <= 1000 && options.Rotation is 0 or 90 or 180 or 270 &&
            Math.Abs(options.X) < 1e7 && Math.Abs(options.Y) < 1e7 &&
            options.Width is > 0 and <= 1e6 && options.Height is > 0 and <= 1e6);
        Need(s.Model is "classic" or "minimal" or "legal" or "premium" &&
            s.Align is "left" or "center" or "right" && s.Opacity is >= 0 and <= 1);
        CleanText(s.Reason, 100); CleanText(s.Location, 100);
        if (options.TsaUrl != null) TimestampClient.ValidateEndpoint(options.TsaUrl);
    }
    public static void NoDuplicateKeys(JsonElement node)
    {
        if (node.ValueKind == JsonValueKind.Object)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in node.EnumerateObject()) { Need(seen.Add(p.Name)); NoDuplicateKeys(p.Value); }
        }
        else if (node.ValueKind == JsonValueKind.Array) foreach (var item in node.EnumerateArray()) NoDuplicateKeys(item);
    }
}
