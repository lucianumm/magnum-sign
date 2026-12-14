namespace MagnumSign.Core;

public sealed class SignException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public sealed record CertificateInfo(string Id, string Name, string? Document, string? Company,
    string? Responsible, string Issuer, string Subject, string IssuerDn, string Serial, string Thumbprint,
    DateTimeOffset NotBefore, DateTimeOffset NotAfter, string Algorithm, string[] Purposes, string[] Policies,
    bool HasKey, string Chain, string Revocation, string? Provider, string Type, string Status, bool CanSign, bool IcpBrasil);

public sealed record PdfInfo(int PageCount, int SignatureCount, string[] Warnings);
public sealed record SignatureReport(string Name, string Thumbprint, bool Integrity, bool CoversWholeDocument,
    int Revision, string? Date, string Policy, string Timestamp, string Chain = "unknown", string Revocation = "unknown",
    bool LegacySha1 = false);
public sealed record SignOptions(int Page, double X, double Y, double Width, double Height, int Rotation, StampOptions Stamp, string? TsaUrl, bool BasicIcp = true);
public sealed record StampIdentity(string Name, string? Document, string Issuer, bool IcpBrasil);
public sealed record StampOptions(string Model, bool Logo, bool Brand, bool ShowDocument, bool ShowIssuer,
    bool ShowDate, bool Monochrome, double Opacity, string Align, string Reason, string Location);

