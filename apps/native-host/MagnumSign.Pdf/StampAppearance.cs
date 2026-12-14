using iText.IO.Font;
using iText.IO.Image;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Annot;
using iText.Kernel.Pdf.Canvas;
using iText.Kernel.Pdf.Extgstate;
using iText.Kernel.Pdf.Xobject;

using MagnumSign.Core;

namespace MagnumSign.Pdf;

/// <summary>A aparência é incorporada antes do fechamento do documento e do cálculo do ByteRange pelo iText.</summary>
internal sealed class StampAppearance(PdfDocument document, SignOptions options,
    StampIdentity identity, DateTimeOffset now)
{
    private static readonly Lazy<byte[]> Regular = new(() => ReadResource("Inter-Regular.ttf"));
    private static readonly Lazy<byte[]> Bold = new(() => ReadResource("Inter-Bold.ttf"));

    private static readonly Lazy<byte[]> Emblem = new(() => ReadResource("selo.png"));

    public void Apply(PdfWidgetAnnotation widget)
    {
        float w = (float)options.Width;
        float h = (float)options.Height;
        var appearance = new PdfFormXObject(new Rectangle(w, h));
        var canvas = new PdfCanvas(appearance, document);
        // A rotação do viewport é horária. Compensação no espaço PDF (eixo Y para cima).
        switch (options.Rotation)
        {
            case 90: canvas.ConcatMatrix(0, 1, -1, 0, w, 0); break;
            case 180: canvas.ConcatMatrix(-1, 0, 0, -1, w, h); break;
            case 270: canvas.ConcatMatrix(0, -1, 1, 0, 0, h); break;
        }
        if (options.Rotation is 90 or 270) (w, h) = (h, w);
        Draw(canvas, w, h);
        canvas.Release();
        appearance.GetPdfObject().MakeIndirect(document);
        widget.SetNormalAppearance(appearance.GetPdfObject());
        widget.SetModified();
    }

    private void Draw(PdfCanvas c, float width, float height)
    {
        var style = options.Stamp;
        bool mono = style.Monochrome || style.Model == "legal";
        bool minimal = style.Model == "minimal";
        bool premium = style.Model == "premium";
        bool emblem = style.Logo && !minimal;
        var ink = mono ? new DeviceRgb(0, 0, 0) : new DeviceRgb(16, 24, 39);
        var gray = mono ? ink : new DeviceRgb(51, 65, 85);
        var accent = mono ? ink : new DeviceRgb(158, 125, 63);
        var edge = mono ? ink : premium ? accent : new DeviceRgb(196, 204, 213);
        var regular = Embedded(Regular.Value);
        var bold = Embedded(Bold.Value);
        double scale = Math.Min(width / 288d, height / 90d);
        c.ConcatMatrix(scale, 0, 0, scale, 0, 0);
        double w = width / scale;
        double h = height / scale;

        if (style.Opacity > 0)
        {
            c.SaveState();
            if (style.Opacity < 1) c.SetExtGState(new PdfExtGState().SetFillOpacity((float)style.Opacity));
            c.SetFillColor(ColorConstants.WHITE).Rectangle(0, 0, w, h).Fill().RestoreState();
        }
        if (minimal) c.SetStrokeColor(accent).SetLineWidth(2).MoveTo(1, 0).LineTo(1, h).Stroke();
        else c.SetStrokeColor(edge).SetLineWidth(.8f).Rectangle(.5, .5, w - 1, h - 1).Stroke();
        if (premium) c.SetStrokeColor(accent).SetLineWidth(.35f).Rectangle(3, 3, w - 6, h - 6).Stroke();

        double left = emblem ? 55 : 12;
        double available = w - left - 12;
        if (emblem)
        {
            // Em sobreposição, o traço vetorial mantém o fundo transparente.
            if (mono || style.Opacity == 0)
                DrawLogo(c, 10, (h - 38) / 2, premium ? accent : ink, accent);
            else
            {
                float bottom = (float)((h - 34) / 2);
                c.SaveState().RoundRectangle(9, bottom, 34, 34, 6).Clip().EndPath();
                c.AddImageFittedIntoRectangle(ImageDataFactory.Create(Emblem.Value),
                    new Rectangle(9, bottom, 34, 34), false);
                c.RestoreState();
            }
            c.SetStrokeColor(edge).SetLineWidth(.45f).MoveTo(47, 11).LineTo(47, h - 11).Stroke();
        }

        var lines = new List<string>();
        string certType = identity.IcpBrasil ? "Certificado digital ICP-Brasil" : "Certificado digital";
        lines.Add(style.ShowDocument && !string.IsNullOrWhiteSpace(identity.Document)
            ? $"{identity.Document}  ·  {certType}" : certType);
        if (style.ShowDate) lines.Add($"Data declarada: {now:dd/MM/yyyy} às {now:HH:mm:ss} (UTC{now:zzz})");
        if (style.ShowIssuer && !minimal && !string.IsNullOrWhiteSpace(identity.Issuer))
            lines.Add("AC: " + identity.Issuer);

        double top = (h + 28 + lines.Count * 10) / 2;
        Line("ASSINADO DIGITALMENTE POR", bold, 7.25f, premium ? accent : gray, top - 1);
        Line(identity.Name, bold, minimal ? 14 : 12, ink, top - 15);
        double y = top - 27;
        foreach (string detail in lines)
        {
            Line(detail, regular, 7.8f, gray, y);
            y -= 10;
        }
        if (!minimal) Line("Verificação: validar.iti.gov.br", regular, 6.6f, gray, 8, "left", available * .51);
        if (style.Brand) Line("Assinado com Magnum Sign", bold, 6.4f, premium ? accent : gray, 8, "right", available * .47);

        void Line(string text, PdfFont font, float max, Color color, double baseline, string? align = null, double? limit = null)
        {
            if (string.IsNullOrWhiteSpace(text)) return;
            float fontSize = Math.Min(max, (float)(limit ?? available) / font.GetWidth(text, 1));
            double delta = available - font.GetWidth(text, fontSize);
            double x = left + ((align ?? style.Align) switch { "center" => delta / 2, "right" => delta, _ => 0 });
            c.SetFillColor(color).BeginText().SetFontAndSize(font, fontSize)
                .MoveText(x, baseline).ShowText(text).EndText();
        }
    }

    private static void DrawLogo(PdfCanvas c, double x, double y, Color ink, Color gold)
    {
        c.SaveState().ConcatMatrix(1, 0, 0, 1, x, y).SetLineJoinStyle(1).SetLineCapStyle(1);
        c.SetStrokeColor(ink).SetLineWidth(1.9f).MoveTo(16, 36).LineTo(30, 31).LineTo(30, 20)
            .CurveTo(30, 12, 25, 6, 16, 2).CurveTo(7, 6, 2, 12, 2, 20).LineTo(2, 31).ClosePath().Stroke();
        c.SetLineWidth(2.35f).MoveTo(9, 17).LineTo(9, 27).LineTo(16, 20).LineTo(23, 27).LineTo(23, 20).Stroke();
        c.SetStrokeColor(gold).SetLineWidth(2).MoveTo(12, 14).LineTo(16, 10).LineTo(23, 17).Stroke().RestoreState();
    }

    private static PdfFont Embedded(byte[] bytes) =>
        PdfFontFactory.CreateFont(bytes, PdfEncodings.IDENTITY_H, PdfFontFactory.EmbeddingStrategy.FORCE_EMBEDDED);

    private static byte[] ReadResource(string name)
    {
        using var file = typeof(StampAppearance).Assembly.GetManifestResourceStream(name)
            ?? throw new SignException("FONT", "Recurso do selo indisponível. Repare a instalação.");
        using var temp = new MemoryStream();
        file.CopyTo(temp);
        return temp.ToArray();
    }
}
