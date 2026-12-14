using iText.Forms;
using iText.Forms.Fields;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Annot;
using iText.Signatures;
using MagnumSign.Core;

namespace MagnumSign.Pdf;

/// <summary>
/// Cria o campo e a anotação como o mesmo objeto PDF desde o início. O caminho padrão
/// de criar dois objetos e depois mesclá-los libera uma referência na tabela xref.
/// Alguns validadores de revisões interpretam essa liberação como remoção de conteúdo.
/// </summary>
internal sealed class IncrementalSigner(PdfReader reader, Stream output, SignOptions options,
    StampIdentity identity, DateTimeOffset now)
    : PdfSigner(reader, output, new StampingProperties().UseAppendMode())
{
    protected override PdfSigFieldLock CreateNewSignatureFormField(PdfAcroForm form, string name)
    {
        var document = GetDocument();
        var page = document.GetPage(options.Page);
        var widget = new PdfWidgetAnnotation(GetSignerProperties().GetPageRect());
        widget.SetFlags(PdfAnnotation.PRINT | PdfAnnotation.LOCKED);
        widget.SetPage(page);
        var field = widget.GetPdfObject();
        field.Put(PdfName.FT, PdfName.Sig);
        field.Put(PdfName.T, new PdfString(name));
        field.Put(PdfName.V, GetSignatureDictionary().GetPdfObject());
        field.MakeIndirect(document);
        new StampAppearance(document, options, identity, now).Apply(widget);
        form.AddField(PdfFormField.MakeFormField(field, document), page);
        if (form.GetPdfObject().IsIndirect()) form.SetModified();
        else document.GetCatalog().SetModified();
        return null!;
    }

    protected override PdfSigFieldLock PopulateExistingSignatureFormField(PdfAcroForm form) =>
        throw new SignException("PDF_COLLISION", "Não é permitido substituir campos de assinatura.");
}
