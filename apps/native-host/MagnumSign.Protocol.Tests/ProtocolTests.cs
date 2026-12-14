using System.Text.Json;
using System.Net;
using MagnumSign.Core;
using MagnumSign.Cryptography;
using MagnumSign.Host;
using MagnumSign.Pdf;
using MagnumSign.Security;
using MagnumSign.Validation;
using static MagnumSign.Protocol.Tests.ProtocolFixture;

namespace MagnumSign.Protocol.Tests;

public class ProtocolTests
{
    private sealed class ApprovalClock : TimeProvider
    {
        private readonly DateTimeOffset current = DateTimeOffset.UtcNow;
        internal TimeSpan Elapsed { get; set; }
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;
        public override long GetTimestamp() => Elapsed.Ticks;
        // O relógio civil congelado não deve estender a aprovação.
        public override DateTimeOffset GetUtcNow() => current;
    }

    [Fact]
    public void ApprovalLifetimeUsesElapsedTimeEvenIfTheWallClockStops()
    {
        var clock = new ApprovalClock();
        using var test = new ProtocolFixture(clock);
        test.Upload(TestDocument());
        var approval = new Approval(test.Binding(), true);
        clock.Elapsed = TimeSpan.FromMinutes(3);
        Error("CONSENT", () => test.Call("signPdf", approval));
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void ExpiryWhileWaitingForNativeApprovalConsumesBindingWithoutKeyAccess()
    {
        var clock = new ApprovalClock();
        using var test = new ProtocolFixture(clock);
        test.Upload(TestDocument());
        var approval = new Approval(test.Binding(), true);
        test.Consent.Authorize = true;
        test.Consent.DuringPrompt = () => clock.Elapsed = TimeSpan.FromSeconds(181);
        Error("EXPIRED", () => test.Call("signPdf", approval));
        Assert.Equal("failed", test.Channel.Status);
        Error("CONSENT", () => test.Call("signPdf", approval));
        Assert.Single(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void RejectsRevokedMetadataEvenIfProviderAccidentallyClaimsEligibility()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        test.Credentials.Revocation = "revoked";
        Error("CERTIFICATE_BLOCKED", () => test.PrepareDocument());
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void RejectsOutOfPageOrIllegibleStampBeforeReview()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        foreach (var invalid in new[] { Options with { X = -1 }, Options with { Y = 800 },
            Options with { Width = 143 }, Options with { Height = 47 }, Options with { Rotation = 90 } })
            Error("INVALID_INPUT", () => test.PrepareDocument(invalid));
        Assert.Equal("received", test.Channel.Status);
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void FiltersNonPublicTimestampDestinationsOfflineIncludingMappedAddresses()
    {
        foreach (var ip in new[] { "127.0.0.1", "10.0.0.1", "100.127.255.254", "169.254.10.20", "172.31.0.1",
                     "192.0.2.1", "192.168.12.20", "198.51.100.10", "203.0.113.4", "224.0.0.1",
                     "::ffff:127.0.0.1", "::ffff:192.168.0.1", "fe80::1", "::1", "fc00::1", "2001:db8::1", "3fff::1" })
            Assert.False(TimestampClient.IsAllowedTimestampAddress(IPAddress.Parse(ip)));
        Assert.True(TimestampClient.IsAllowedTimestampAddress(IPAddress.Parse("8.8.8.8")));
        Assert.True(TimestampClient.IsAllowedTimestampAddress(IPAddress.Parse("2606:4700:4700::1111")));
    }

    [Fact]
    public void RejectsAmbiguousAndLocalTimestampEndpointsBeforeReview()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        foreach (var url in new[] { "https://abc.local/", "https://abc.localhost/", "https://abc.home.arpa/",
                     "https://example.org./", "https://example.org/x y", "https://example.org/a\r\nb",
                     "https://example.org\\other", "https://@example.org/", "https://example.org/a\u202Eb" })
            Error("TSA_URL", () => test.PrepareDocument(Options with { TsaUrl = url }));
        test.Binding(Options with { TsaUrl = "https://tsa.example.org:443/carimbo%20do%20tempo" });
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void DiscoveryNeverAcquiresAKeyOrEnablesNetworkImplicitly()
    {
        using var test = new ProtocolFixture();
        Assert.True(test.Call("ping").GetProperty("pong").GetBoolean());
        Assert.Equal(1, test.Call("getVersion").GetProperty("protocolVersion").GetInt32());
        var capabilities = test.Call("getCapabilities");
        Assert.Equal(Guard.MaxInput, capabilities.GetProperty("maxBytes").GetInt32());
        Assert.Equal(Guard.Chunk, capabilities.GetProperty("chunkBytes").GetInt32());
        Assert.Equal(1, test.Call("listCertificates").GetArrayLength());
        var query = new Query(test.Credentials.Id, true);
        Assert.Equal(query.Id, test.Call("getCertificateDetails", query).GetProperty("id").GetString());
        Assert.False(test.Credentials.LastOnline);
        test.Call("validateCertificate", query);
        Assert.True(test.Credentials.LastOnline);
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void LargeRoundTripPreservesEarlierPdfVersionsAndValidatesEveryRevision()
    {
        using var test = new ProtocolFixture();
        var pdf = TestDocument(true);
        Assert.True(pdf.Length > 2 * Guard.Chunk);
        var hash = Guard.Hash(pdf);
        test.Upload(pdf);
        var initial = test.Call("validatePdfSignature");
        Assert.Equal(0, initial.GetProperty("reports").GetArrayLength());
        var challenge = test.Binding();
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
        Error("INVALID_INPUT", () => test.Call("readResultChunk", new Read(0)));
        test.Approve(challenge);
        var approval = Assert.Single(test.Consent.Requests);
        Assert.Equal(("contrato.pdf", hash, test.Credentials.Id, Options), approval);
        var signed = test.DownloadVerified();
        Assert.True(signed.AsSpan().StartsWith(pdf));
        Assert.Equal(hash, Guard.Hash(pdf));
        Error("INVALID_INPUT", () => test.Call("readResultChunk", new Read(-1)));
        Error("INVALID_INPUT", () => test.Call("readResultChunk", new Read(int.MaxValue)));
        Error("CONSENT", () => test.Call("signPdf", new Approval(challenge, true)));
        Assert.Equal(1, test.Credentials.KeyAcquisitions);
        var old = test.Message("readResultChunk", new Read(0));
        test.Clear();
        Error("SESSION", () => test.Channel.Handle(old));

        test.Upload(signed);
        Assert.Equal(1, test.Call("validatePdfSignature").GetProperty("reports").GetArrayLength());
        var again = test.PrepareDocument(Options with { Y = 75 });
        Assert.Equal(1, again.GetProperty("info").GetProperty("signatureCount").GetInt32());
        Assert.True(again.GetProperty("info").GetProperty("warnings").GetArrayLength() > 0);
        test.Approve(again.GetProperty("binding").GetString()!);
        var twice = test.DownloadVerified(2);
        Assert.True(twice.AsSpan().StartsWith(signed));
        Assert.Equal(2, test.Credentials.KeyAcquisitions);
        Assert.Equal(2, PdfEngine.Verify(twice).Length);
        Error("INVALID_RESULT", () => ReleaseCheck.Check(signed, twice, 1, "outro certificado"));
        Error("REVISION_CHANGED", () => ReleaseCheck.Check(twice, signed, 1, test.Credentials.Thumbprint));
        test.Clear();
    }

    [Fact]
    public void ConfirmationRejectsWrongBindingMissingConsentAndReplayAcrossSessions()
    {
        using var test = new ProtocolFixture();
        var pdf = TestDocument();
        test.Upload(pdf);
        var first = test.Binding();
        Error("CONSENT", () => test.Call("signPdf", new Approval(Guard.Hash(pdf), true)));
        Error("CONSENT", () => test.Call("signPdf", new Approval(first, false)));
        Error("INVALID_INPUT", () => test.PrepareDocument(Options with { X = 40 }));
        Assert.Throws<JsonException>(() => test.Call("signPdf", new { binding = first, confirmed = true, page = 4 }));
        test.Clear("cancelOperation");
        test.Upload(pdf);
        var second = test.Binding(Options with { X = 40 });
        Assert.NotEqual(first, second);
        Error("CONSENT", () => test.Call("signPdf", new Approval(first, true)));
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void NativeDeclineConsumesApprovalAndNeverOpensTheKey()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        var approval = new Approval(test.Binding(), true);
        Error("CANCELLED", () => test.Call("signPdf", approval));
        Assert.Equal("failed", test.Channel.Status);
        test.Consent.Authorize = true;
        Error("CONSENT", () => test.Call("signPdf", approval));
        Error("INVALID_INPUT", () => test.Call("readResultChunk", new Read(0)));
        Assert.Single(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
        test.Clear();
    }

    [Fact]
    public void ChangedOrBlockedCredentialsStopBeforeTheKeyIsOpened()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        test.Credentials.Eligible = false;
        Error("CERTIFICATE_BLOCKED", () => test.PrepareDocument());
        test.Credentials.Eligible = true;
        var approval = new Approval(test.Binding(), true);
        test.Credentials.Revocation = "unknown";
        test.Consent.Authorize = true;
        Error("CERTIFICATE_CHANGED", () => test.Call("signPdf", approval));
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
        Assert.Equal("failed", test.Channel.Status);
        Error("INVALID_INPUT", () => test.Call("validatePdfSignature"));
    }

    [Fact]
    public void SimulatedIcpMetadataNeverBypassesUnknownRevocationForAdRb()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        test.Credentials.SimulatedIcpPolicy = true;
        test.Credentials.Revocation = "unknown";
        Error("REVOCATION_UNKNOWN", () => test.PrepareDocument(Options with { BasicIcp = true }));
        Assert.Equal("received", test.Channel.Status);
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void DifferentPrivateCredentialCannotReplaceApprovedCertificate()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        var approval = new Approval(test.Binding(), true);
        test.Credentials.SubstituteKey = true;
        test.Consent.Authorize = true;
        Error("INVALID_INPUT", () => test.Call("signPdf", approval));
        Assert.Equal("failed", test.Channel.Status);
        Error("INVALID_INPUT", () => test.Call("readResultChunk", new Read(0)));
    }

    [Fact]
    public void RejectsWrongOrderMalformedLengthsAndMissingFragments()
    {
        using var test = new ProtocolFixture();
        var pdf = TestDocument(true);
        var first = Convert.ToBase64String(pdf.AsSpan(0, Guard.Chunk));
        test.BeginSession(pdf);
        Error("SEQUENCE", () => test.Call("appendDocumentChunk", new Block(1, first)));
        Error("INVALID_INPUT", () => test.Call("appendDocumentChunk", new Block(0, "abcd")));
        Error("INVALID_INPUT", () => test.Call("appendDocumentChunk", new Block(0, new string('!', first.Length))));
        Error("INVALID_INPUT", () => test.PrepareDocument());
        Assert.Equal(0, test.Call("getOperationStatus").GetProperty("received").GetInt32());
        test.Call("appendDocumentChunk", new Block(0, first));
        Error("SEQUENCE", () => test.Call("appendDocumentChunk", new Block(0, first)));
        Assert.Equal(Guard.Chunk, test.Call("getOperationStatus").GetProperty("received").GetInt32());
        var stale = test.Message("getOperationStatus");
        test.Clear("cancelOperation");
        test.BeginSession(pdf);
        Error("SESSION", () => test.Channel.Handle(stale));
        Assert.Equal(0, test.Call("getOperationStatus").GetProperty("received").GetInt32());
    }

    [Fact]
    public void RejectsDigestFailureAndResetsTransfer()
    {
        using var test = new ProtocolFixture();
        var pdf = TestDocument();
        test.BeginSession(pdf, Guard.Hash([1, 2, 3]));
        Error("DIGEST", () => test.Call("appendDocumentChunk", new Block(0, Convert.ToBase64String(pdf))));
        Assert.Equal("idle", test.Channel.Status);
        Error("SESSION", () => test.PrepareDocument());
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void RejectsDamagedInputBeforeAcquiringKeyOrShowingNativePrompt()
    {
        using var test = new ProtocolFixture();
        test.Upload("%PDF-1.7\n corrompido"u8.ToArray());
        Error("PDF_INVALID", () => test.PrepareDocument());
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void EnforcesRequestVersionUniquenessTimestampAndStrictSchema()
    {
        using var test = new ProtocolFixture();
        var request = test.Message("ping");
        Error("VERSION", () => test.Channel.Handle(request with { ProtocolVersion = 2 }));
        Error("REQUEST_ID", () => test.Channel.Handle(request with { RequestId = Guid.Empty }));
        test.Channel.Handle(request);
        Error("REQUEST_ID", () => test.Channel.Handle(request));
        Error("INVALID_INPUT", () => test.Channel.Handle(test.Message("ping") with { Timestamp = DateTimeOffset.UtcNow.AddHours(-1) }));
        Error("INVALID_INPUT", () => test.Channel.Handle(test.Message("ping") with { Timestamp = DateTimeOffset.UtcNow.AddHours(1) }));
        Error("INVALID_INPUT", () => test.Call("ping", new[] { 1, 2, 3 }));
        Assert.Throws<JsonException>(() => test.Call("ping", new { extra = 1 }));
        Assert.Throws<JsonException>(() => test.Call("createSigningSession", new { name = "a.pdf", size = 10 }));
        Assert.Throws<JsonException>(() => test.Call("createSigningSession", new { name = "a.pdf", size = "10", sha256 = Guard.Hash([]) }));
        Assert.Throws<JsonException>(() => test.Call("createSigningSession", new { name = (string?)null, size = 10, sha256 = Guard.Hash([]) }));
        using var duplicate = JsonDocument.Parse("""{"payload":[{"a":1,"\u0061":2}]}""");
        Error("INVALID_INPUT", () => Guard.NoDuplicateKeys(duplicate.RootElement));
    }

    [Fact]
    public void RejectsPathTraversalMisleadingNamesAndOversizedInputs()
    {
        using var test = new ProtocolFixture();
        var goodHash = Guard.Hash([]);
        foreach (var filename in new[] { "../f.pdf", @"..\f.pdf", "pasta:arquivo.pdf", "a.pdf.exe", "a\u202epdf.pdf",
                                         "a\r.pdf", "a\0.pdf", new string('q', 200) + ".pdf" })
            Error("INVALID_INPUT", () => test.Call("createSigningSession", new Begin(filename, 32, goodHash)));
        foreach (var size in new[] { -1, 0, 7, Guard.MaxInput + 1, int.MaxValue })
            Error("SIZE", () => test.Call("createSigningSession", new Begin("f.pdf", size, goodHash)));
        Error("SIZE", () => test.Call("createSigningSession", new Begin("f.pdf", 32, "invalid")));
        Assert.Equal("idle", test.Channel.Status);
    }

    [Fact]
    public void SessionRejectsConcurrentCreationForeignCommandsAndUnpreparedSigning()
    {
        using var test = new ProtocolFixture();
        test.BeginSession(TestDocument());
        Error("BUSY", () => test.Call("createSigningSession", new Begin("f.pdf", 10, Guard.Hash([]))));
        Error("SESSION", () => test.Channel.Handle(test.Message("cancelOperation") with { SessionId = Guid.NewGuid() }));
        Error("CONSENT", () => test.Call("signPdf", new Approval(Guard.Hash([]), true)));
        Error("ACTION", () => test.Call("unknownAction"));
        Assert.Equal("receiving", test.Channel.Status);
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }

    [Fact]
    public void RejectsUnsafeStampOptionsAndEndpointsBeforeConsent()
    {
        using var test = new ProtocolFixture();
        test.Upload(TestDocument());
        var s = Options.Stamp;
        foreach (var options in new[] { Options with { Page = 0 }, Options with { Page = 2 },
            Options with { Rotation = 45 }, Options with { Width = 0 }, Options with { Height = -1 },
            Options with { X = 1e8 }, Options with { Stamp = s with { Reason = "x\ny" } },
            Options with { Stamp = s with { Location = new string('x', 101) } },
            Options with { Stamp = s with { Opacity = 4 } }, Options with { Stamp = s with { Model = "outro" } },
            Options with { Stamp = s with { Align = "inválido" } } })
            Error("INVALID_INPUT", () => test.PrepareDocument(options));

        foreach (var endpoint in new[] { "http://example.org", "https://localhost", "https://127.0.0.1",
            "https://[::1]", "https://user@example.org", "https://example.org:8443", "file:///C:/cert" })
            Error("TSA_URL", () => test.PrepareDocument(Options with { TsaUrl = endpoint }));
        Assert.Equal("received", test.Channel.Status);
        Assert.Empty(test.Consent.Requests);
        Assert.Equal(0, test.Credentials.KeyAcquisitions);
    }
}
