namespace MagnumSign.Certificates.Tests;

// Read-only integration. Only counts can appear in output, never names or identifiers.
public class WindowsIntegrationTests(Xunit.Abstractions.ITestOutputHelper output)
{
    [Fact]
    [Trait("Category", "WindowsReadOnly")]
    public void ReadsWindowsStoresOffline()
    {
        var results = CertificateStore.List();
        output.WriteLine($"Certificados distintos lidos em modo local: {results.Length}.");
        Assert.Equal(results.Length, results.Select(c => c.Id).Distinct().Count());
        Assert.True(results.All(c => c.Id.Length == 64 && c.Id.All(char.IsAsciiHexDigitUpper)));
    }

    [Fact]
    [Trait("Category", "WindowsReadOnly")]
    public void EnumeratesKspAndCspWithoutAccessingKeys()
    {
        Assert.True(WindowsProvider.HasKsp("Microsoft Software Key Storage Provider"));
        Assert.True(WindowsProvider.HasCsp("Microsoft Enhanced RSA and AES Cryptographic Provider", 24));
        Assert.False(WindowsProvider.HasKsp("Exemplo inexistente"));
        Assert.False(WindowsProvider.HasCsp("Exemplo inexistente", 24));
    }
}

