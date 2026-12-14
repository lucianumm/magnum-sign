using MagnumSign.Core;
using MagnumSign.Pdf;

namespace MagnumSign.Validation;

public static class ReleaseCheck
{
    public static SignatureReport[] Check(byte[] original, byte[] output, int previous, string thumbprint)
    {
        if (output.Length <= original.Length || !output.AsSpan(0,original.Length).SequenceEqual(original))
            throw new SignException("REVISION_CHANGED", "A revisão original não foi preservada.");
        var reports = PdfEngine.Verify(output);
        var final = reports.Where(s => s.CoversWholeDocument).ToArray();
        if (reports.Length != previous + 1 || final.Length != 1 || final[0].LegacySha1 || reports.Any(s => !s.Integrity) ||
            !string.Equals(final[0].Thumbprint,thumbprint,StringComparison.OrdinalIgnoreCase))
            throw new SignException("INVALID_RESULT", "A integridade de uma assinatura ou o certificado não foi confirmado. O arquivo foi retido.");
        return reports;
    }
}
