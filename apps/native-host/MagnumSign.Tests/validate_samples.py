"""Teste independente apenas para as amostras efêmeras geradas por PdfTests."""

import argparse
from pathlib import Path

from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko_certvalidator import ValidationContext


def verify(filename: Path, count: int) -> None:
    with filename.open("rb") as stream:
        reader = PdfFileReader(stream, strict=True)
        signatures = reader.embedded_signatures
        if len(signatures) != count:
            raise ValueError(f"Número inesperado de assinaturas em {filename.name}")
        for index, sig in enumerate(signatures):
            if sig.signer_cert.subject.native.get("common_name") != "Magnum Sign TESTE LOCAL":
                raise ValueError("Use somente os arquivos efêmeros de teste do projeto.")
            # Âncora artificial somente neste processo. Não comprova confiança pública.
            context = ValidationContext(trust_roots=[sig.signer_cert], allow_fetching=False)
            result = validate_pdf_signature(sig, signer_validation_context=context)
            final = index == count - 1
            expected_coverage = "ENTIRE_FILE" if final else "ENTIRE_REVISION"
            expected_change = "NONE" if final else "FORM_FILLING"
            if not (result.valid and result.intact and result.coverage.name == expected_coverage
                    and result.modification_level.name == expected_change):
                raise ValueError(f"Falha de validação em {filename.name}, assinatura {index + 1}")
            print(filename.name, index + 1, result.coverage.name, result.modification_level.name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("diretorio", type=Path)
    directory = parser.parse_args().diretorio
    original = (directory / "original.pdf").read_bytes()
    signed = (directory / "signed.pdf").read_bytes()
    double = (directory / "double.pdf").read_bytes()
    if not original or not signed.startswith(original) or not double.startswith(signed):
        raise ValueError("A revisão anterior foi alterada.")
    verify(directory / "signed.pdf", 1)
    verify(directory / "double.pdf", 2)
    for angle in (0, 90, 180, 270):
        verify(directory / f"ecdsa-{angle}.pdf", 1)


if __name__ == "__main__":
    main()
