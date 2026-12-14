using System.Text.Json;
using MagnumSign.Core;
using MagnumSign.Host;
using MagnumSign.Security;

namespace MagnumSign.Protocol.Tests;

// This suite uses the same per-user signing mutex as the other protocol tests.
[CollectionDefinition("BrowserTranscript", DisableParallelization = true)]
public sealed class BrowserTranscriptCollection;

[Collection("BrowserTranscript")]
public sealed class BrowserTranscriptTests
{
    [Fact]
    public void RecordVerifiedPdfAndConsentOutcomesForIsolatedChrome()
    {
        using var test = new ProtocolFixture();
        var input = ProtocolFixture.TestDocument(severalChunks: true);
        var version = test.Call("getVersion");
        var certificates = test.Call("listCertificates");
        var options = new SignOptions(1, 289, 18, 288, 90, 0,
            new("classic", true, true, true, true, true, false, 1, "left", "", ""), null, true);
        var prepare = new Prepare(test.Credentials.Id, false, options);
        var start = new Begin("contrato.pdf", input.Length, Guard.Hash(input));
        var cases = new Dictionary<string, object>();
        var bindings = new HashSet<string>();
        foreach (var scenario in new[] { "inspect", "cancel", "decline", "approve", "corrupt", "disconnect" })
        {
            var previous = test.Credentials.KeyAcquisitions;
            var sessionId = test.BeginSession(input);
            var acknowledgments = new List<JsonElement>();
            foreach (var part in input.Chunk(Guard.Chunk))
                acknowledgments.Add(test.Call("appendDocumentChunk",
                    new Block(acknowledgments.Count, Convert.ToBase64String(part))));
            Assert.True(acknowledgments.Count > 1);
            var frames = new Dictionary<string, object>
            {
                ["createSigningSession"] = new { sessionId, chunkBytes = Guard.Chunk },
                ["appendDocumentChunk"] = acknowledgments
            };
            cases[scenario] = frames;
            if (scenario == "inspect")
            {
                frames["validatePdfSignature"] = test.Call("validatePdfSignature");
                test.Clear();
                continue;
            }

            var review = test.Call("preparePdf", prepare);
            frames["preparePdf"] = review;
            var binding = review.GetProperty("binding").GetString()!;
            Assert.True(bindings.Add(binding));
            Assert.Equal(previous, test.Credentials.KeyAcquisitions);
            if (scenario == "cancel")
            {
                test.Clear("cancelOperation");
                continue;
            }

            var approval = new Approval(binding, true);
            test.Consent.Authorize = scenario != "decline";
            if (scenario == "decline")
            {
                var error = Assert.Throws<SignException>(() => test.Call("signPdf", approval));
                Assert.Equal("CANCELLED", error.Code);
                frames["error"] = new { errorCode = error.Code, error = error.Message };
                Assert.Equal(previous, test.Credentials.KeyAcquisitions);
                test.Clear();
                continue;
            }

            frames["signPdf"] = test.Call("signPdf", approval);
            Assert.Equal(previous + 1, test.Credentials.KeyAcquisitions);
            Assert.Equal((start.Name, start.Sha256, prepare.CertificateId, options), test.Consent.Requests[^1]);
            var result = test.DownloadVerified();
            Assert.True(result.AsSpan().StartsWith(input));
            Assert.Equal(start.Sha256, Guard.Hash(input));
            frames["validatePdfSignature"] = test.Call("validatePdfSignature");
            var chunks = new List<JsonElement>();
            for (var index = 0; index * Guard.Chunk < result.Length; index++)
                chunks.Add(test.Call("readResultChunk", new Read(index)));
            Assert.True(chunks.Count > 1);
            frames["readResultChunk"] = chunks;
            test.Clear();
        }
        Assert.Equal(3, test.Credentials.KeyAcquisitions);
        Assert.Equal(4, test.Consent.Requests.Count);

        // Opt-in only. No key material or personal data is exported.
        var output = Environment.GetEnvironmentVariable("MAGNUM_FLOW_FIXTURE");
        if (string.IsNullOrWhiteSpace(output)) return;
        Assert.True(Path.IsPathFullyQualified(output) && Path.GetExtension(output) == ".json");
        Directory.CreateDirectory(Path.GetDirectoryName(output)!);
        var fixture = new { kind = "magnum-test-only-v1", input, start, version, certificates, prepare, cases };
        File.WriteAllBytes(output, JsonSerializer.SerializeToUtf8Bytes(fixture, Guard.Json));
    }
}
