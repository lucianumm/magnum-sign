# Assinatura e verificação do PDF

O selo colorido usa o emblema da Lumen Axis. Quando há sobreposição, fundo totalmente transparente ou impressão monocromática, o símbolo usa traços vetoriais para preservar a legibilidade. O modelo Minimal omite o emblema. A aparência é incorporada antes da assinatura.

## Escopo da implementação

O motor usa o iText .NET para abrir o PDF, criar o campo de assinatura, compor o selo vetorial e gravar uma revisão incremental. A chave permanece associada ao certificado do Windows. A operação privada é solicitada pelo [SignedCms do .NET](https://learn.microsoft.com/dotnet/api/system.security.cryptography.pkcs.signedcms.computesignature?view=net-10.0) com a possibilidade de autenticação pela interface do provedor. O software não solicita o PIN.

O resultado é uma assinatura criptográfica incorporada ao PDF. Os testes de desenvolvimento não demonstram homologação pelo ITI, conformidade integral com uma política nem efeitos jurídicos em um caso concreto.

### Seleção do perfil

| Condição na operação confirmada | Filtro e subfiltro gravados | Conteúdo |
|---|---|---|
| Perfil básico ICP escolhido, certificado identificado como ICP-Brasil, cadeia aceita, revogação comprovada no host e sem TSA | `PBAD_PAdES` e `PBAD.PAdES` | Atributos da política PAdES AD-RB 1.3, incluindo a referência explícita à política |
| Perfil ETSI ou certificado sem confirmação de vínculo ICP | `Adobe.PPKLite` e `ETSI.CAdES.detached` | CMS destacado com atributo de identificação do certificado, sem declaração de política ICP |
| TSA configurada | `Adobe.PPKLite` e `ETSI.CAdES.detached` | Fluxo anterior com token RFC 3161 associado ao valor da assinatura. O perfil ICP AD-RT não é declarado |

O perfil PBAD pode exigir suporte específico no leitor. Quando o destinatário usa um leitor sem esse suporte, considere o perfil ETSI antes de assinar e confirme os requisitos do procedimento com o destinatário. Não há conversão posterior do campo assinado.

O bloqueio de revogação inconclusiva para AD-RB pertence ao host. Para o perfil ETSI, o host pode autorizar a operação com aviso explícito. A indisponibilidade da consulta não comprova ausência de revogação.

## Referência de política

Consulta em 13 de dezembro de 2026 à [relação de atos do ITI](https://www.gov.br/iti/pt-br/assuntos/legislacao/instrucoes-normativas) e aos [documentos principais](https://www.gov.br/iti/pt-br/assuntos/legislacao/documentos-principais).

- [DOC-ICP-15](https://repositorio.iti.gov.br/resolucoes/Resolucao182_DOC-ICP-15.htm) e [DOC-ICP-15.01](https://repositorio.iti.gov.br/instrucoes-normativas/IN2021_01_DOC-ICP-15.01.htm) orientam os conceitos, a geração e a verificação.
- [DOC-ICP-15.02, versão 5.0](https://repositorio.iti.gov.br/instrucoes-normativas/IN2026_43_DOC-ICP-15.02.htm), em especial as tabelas de atributos e do dicionário de assinatura, fundamenta a separação entre dados CMS e informações do PDF.
- [DOC-ICP-15.03, versão 10.0](https://repositorio.iti.gov.br/instrucoes-normativas/IN2026_44_DOC-ICP-15.03.htm), anexo 1 e item 11 do anexo 2, fundamenta os algoritmos, atributos e valores da política básica PAdES. A [tabela de políticas AD-RB](https://www.gov.br/iti/pt-br/assuntos/repositorio/assinatura-digital-com-referencia-basica-ad-rb) identifica a versão 1.3 como vigente na consulta e a 1.2 como revogada.
- O [guia do VALIDAR](https://validar.iti.gov.br/guia-desenvolvedor.html) distingue PDFs com CMS ou CAdES de assinaturas PAdES do padrão ICP-Brasil.

O arquivo [PA_PAdES_AD_RB_v1_3.der](https://politicas.icpbrasil.gov.br/PA_PAdES_AD_RB_v1_3.der) encontra-se em `apps/native-host/MagnumSign.Pdf/Policy`, incorporado ao assembly. O identificador é `2.16.76.1.7.1.11.1.3`. O período codificado começa em 23/07/2025 às 00h UTC. O motor interrompe a emissão ao atingir 22/10/2037 às 00h UTC, limite do artefato. Pode haver revogação ou substituição antes disso.

| Valor verificado | SHA-256 hexadecimal |
|---|---|
| Arquivo DER completo, conforme [digest do ITI](https://politicas.icpbrasil.gov.br/PA_PAdES_AD_RB_v1_3der-sha256.txt) e [LPA PAdES](https://www.gov.br/iti/pt-br/assuntos/repositorio/lista-de-politicas-de-assinatura) | `23DA544AEF71F7A75DC85FA6E17A83875741E4BAEF41EC178258A5C86ACE54DD` |
| Hash interno da política, recalculado sobre a concatenação DER de AlgorithmIdentifier e SignPolicyInfo | `23E4BE4B9B362172E4EBB0E72B86A133ECE5AAD843D8651C6E38A0BA3F08FC60` |

`CmsContainer.ReadPolicyHash` verifica o arquivo, os OIDs e o hash interno antes de construir o atributo. O atributo `id-aa-ets-sigPolicyId` inclui o hash **interno** e a URI registrada na LPA, conforme as notas do anexo 1. O aplicativo não baixa o artefato durante a assinatura.

A referência da política foi conferida com a lista publicada, sem implementar a verificação automática contínua da assinatura e da vigência da LPA. Antes de distribuir uma versão e a cada novo ciclo da lista, a equipe responsável deve conferir a lista oficial assinada, as revogações, o artefato e as regras aplicáveis. Se houver mudança, revise os testes, o identificador, o DER, os períodos, os filtros e os hashes em conjunto.

## Como os bytes são assinados

1. O motor verifica o cabeçalho, a leitura estrutural, a quantidade de páginas, as restrições e as assinaturas presentes. Documentos criptografados, com XFA, permissões ou referências condicionais são recusados por precaução. A criação de um novo campo pode estar vedada mesmo quando o preenchimento de um campo vazio é permitido.
2. O retângulo chega em coordenadas do documento com origem inferior esquerda. Os limites consideram a interseção de MediaBox e CropBox. O tamanho físico usa UserUnit, com mínimo de 144 × 48 pontos na orientação de leitura. A rotação total do viewport é compensada na aparência.
3. `IncrementalSigner` adiciona um novo campo de tipo `Sig`, com um identificador aleatório. Campo e widget compartilham um objeto desde a criação. Isso evita liberar referências ao consolidá-los, o que alguns validadores interpretariam como alteração suspeita. O fluxo `/AP /N` usa desenho vetorial e subconjuntos incorporados de Inter. O selo é parte dos bytes assinados.
4. O [PdfSigner do iText](https://api.itextpdf.com/iText/dotnet/latest/classi_text_1_1_signatures_1_1_pdf_signer.html) calcula `ByteRange` e entrega ao contêiner os intervalos concatenados, excluindo o espaço reservado a `Contents`. `SignedCms` processa esses bytes e assina os atributos CMS, com `contentType`, `messageDigest` e [SigningCertificateV2](https://www.rfc-editor.org/rfc/rfc5035.html). Assim, o hash do documento entra no atributo `messageDigest` e o provedor assina os atributos codificados. Não há segunda aplicação de hash sobre o digest isolado do PDF.
5. O motor aceita RSA PKCS#1 v1.5 de pelo menos 2048 bits e ECDSA de pelo menos 256 bits, sempre com SHA-256. No modo AD-RB, o identificador RSA genérico emitido pelo .NET é representado pelo identificador combinado de SHA-256 e RSA, sem mudar o valor da assinatura nem seus atributos autenticados. O iText incorpora o CMS em `Contents`. A cadeia já resolvida fornece os certificados públicos intermediários.
6. A hora em `/M` é declarada pelo computador. Apenas o modo com [RFC 3161](https://www.rfc-editor.org/rfc/rfc3161.html) inclui o carimbo recebido para o resumo do valor da assinatura. A falha na obtenção ou validação retém a saída. Uma nova tentativa sem TSA exige nova confirmação.

## O que a verificação demonstra

O código `SignatureVerifier` valida os intervalos, a localização e o conteúdo da única lacuna, a cobertura da revisão, o signatário CMS único e a assinatura com a chave pública. Para PAdES também verifica atributos de identificação do certificado e do conteúdo. Uma revisão anterior deve autenticar integralmente os bytes da sua própria revisão. O último campo gerado precisa cobrir o arquivo até o fim. O Core compara o prefixo da saída byte a byte com o original e exige os mesmos campos anteriores na mesma ordem.

Para `ETSI.CAdES.detached`, `PBAD.PAdES` e `adbe.pkcs7.detached`, o conteúdo autenticado é a concatenação dos dois intervalos do PDF. Esses formatos continuam proibindo conteúdo encapsulado. Para ler `adbe.pkcs7.sha1`, a [seção 12.8.3.3 da ISO 32000-1](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=483) prevê um CMS com o resumo SHA-1 encapsulado. O leitor exige um valor de 20 bytes do tipo Data, recalcula o resumo pelos intervalos da revisão, compara os valores e verifica a assinatura CMS. Apenas o subfiltro explícito seleciona esse caminho. Uma falha de verificação interrompe a operação.

O formato antigo gera um alerta na revisão e aparece no relatório. Essa conferência tem as limitações de um [algoritmo antigo](https://www.nist.gov/news-events/news/2022/12/nist-retires-sha-1-cryptographic-algorithm). O gerador continua usando SHA-256 para cada nova assinatura. A confiança na época da assinatura anterior não é atestada.

O menu de posição usa os retângulos visíveis dos campos de assinatura da página. O Core confere a interseção com os campos assinados ao preparar e ao assinar o PDF. Quando há sobreposição, o novo selo é desenhado sem preenchimento de fundo, em um campo independente. Textos ainda podem coincidir. A conferência visual permite deslocar o novo selo antes de confirmar. Campos invisíveis de área zero não impõem uma posição.

O reconhecimento de AD-RB confere os filtros, os identificadores dos algoritmos e o atributo de política gerado pelo produto. O diagnóstico é deliberadamente parcial. A confirmação criptográfica de uma revisão não prova que todas as modificações intermediárias eram permitidas. A cadeia e a revogação de cada certificado incorporado são avaliadas pelo Windows no instante da consulta, offline e com os intermediários do CMS. Os dados disponíveis no cache local podem ser insuficientes. O host também avalia separadamente o certificado selecionado e tenta a consulta online quando necessário.

A leitura se restringe aos subfiltros acima e a `Contents` hexadecimal contíguo com preenchimento zero. Outros formatos, inclusive carimbos documentais isolados, podem impedir uma nova assinatura. Documentos com referências DocMDP ou FieldMDP, inclusive permissões condicionais, são bloqueados.

## Testes e pendências

Os testes automatizados em `MagnumSign.Tests` usam certificados efêmeros. A seleção do ramo AD-RB é exercitada em memória somente para testar a codificação do atributo e sua releitura. Nenhuma amostra de desenvolvimento serve como comprovação de confiança ICP-Brasil.

Em ambiente de desenvolvimento, o pyHanko verificou integridade e assinatura CMS de exemplos ETSI RSA e ECDSA, com o certificado efêmero como âncora exclusiva do ensaio. No PDF duplamente assinado, classificou a segunda inclusão como `FORM_FILLING` em relação à primeira revisão. A primeira cobre sua revisão inteira e a segunda cobre o arquivo inteiro. A aparência dos quatro modelos foi conferida com MuPDF.

Permanecem pendentes os ensaios com certificados ICP-Brasil reais, dispositivos A3, um serviço de carimbo confiável, [VALIDAR](https://validar.iti.gov.br/) e Adobe Acrobat Reader. Também permanecem pendentes AD-RT, armazenamento de evidências para longo prazo, verificação histórica completa, auditoria de revisões arbitrárias, atualização autenticada da LPA e avaliação formal dos requisitos [ETSI EN 319 142-1](https://www.etsi.org/deliver/etsi_en/319100_319199/31914201/01.02.01_60/en_31914201v010201p.pdf).

### Como repetir a verificação independente

Use o PowerShell na raiz do repositório com o SDK .NET 10 e Python 3.12. O diretório temporário criado para o ensaio recebe somente exemplos de desenvolvimento e um ambiente Python isolado. O acesso à rede é feito pelo instalador das dependências. A validação do PDF é offline.

```powershell
$ensaio = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("magnum-ensaio-" + [guid]::NewGuid().ToString("N")))
$env:MAGNUM_TEST_ARTIFACTS = $ensaio.FullName
try {
    dotnet test apps/native-host/MagnumSign.Tests -c Release
    if ($LASTEXITCODE -ne 0) { throw "Testes .NET falharam" }
    python -m venv "$ensaio/venv"
    & "$ensaio/venv/Scripts/python.exe" -m pip install pyHanko==0.38.2
    & "$ensaio/venv/Scripts/python.exe" apps/native-host/MagnumSign.Tests/validate_samples.py "$ensaio"
    if ($LASTEXITCODE -ne 0) { throw "Verificação externa falhou" }
} finally {
    Remove-Item Env:MAGNUM_TEST_ARTIFACTS
}
```

Foram conferidas sete assinaturas em seis arquivos. O script recusa um titular diferente do nome de ensaio e **não deve ser usado como validador de documentos reais**, pois confia de forma deliberada no certificado temporário deste teste. Os ensaios de falha da TSA usam uma chamada substituta em memória e uma resposta ASN.1 inválida. Um carimbo rejeitado nunca estabelece hora confiável, mesmo se a assinatura do documento permanecer íntegra.
