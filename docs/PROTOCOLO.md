# Protocolo Native Messaging v1

No Chrome, o Core atende apenas a extensão autorizada. O processo começa sob demanda, recebe mensagens por entrada padrão e responde pela saída padrão. Não há servidor HTTP. O certificado público e o PDF circulam localmente. A chave privada e o PIN nunca fazem parte do protocolo.

No Desktop, o WebView2 carrega o editor dos recursos incorporados. O canal aceita mensagens apenas do documento principal local e as encaminha para o mesmo despachante e a mesma classe `Protocol` no processo da janela. Cada canal tem uma sessão independente. O Desktop exige autorização no Windows e mantém em memória a cópia verificada pelo Core até o descarte. Para salvar, o editor informa o resumo da cópia e sugere um nome. O usuário escolhe o destino no diálogo nativo. A gravação usa criação exclusiva de arquivo.

## Instalação e identidade

| Item | Valor da compilação vinculada à Chrome Web Store |
|---|---|
| Host | `com.magnum.sign` |
| Origem única | `chrome-extension://dkjhpbkpaheohnigmlkplbbgdpcjjamh/` |
| Manifesto | `installer/com.magnum.sign.json`, instalado ao lado de `MagnumSign.Host.exe` |
| Registro por usuário | `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.magnum.sign`, valor padrão com o caminho absoluto do manifesto |
| Cliente | `apps/extension/src/services/native.ts` e validadores em `apps/extension/src/types/index.ts` |
| Host | `apps/native-host/MagnumSign.Host/Program.cs`, `Protocol.cs` e `Providers.cs` |
| Tipos compartilhados no Core | `apps/native-host/MagnumSign.Core/Contracts.cs` |

O Chrome verifica a origem declarada no manifesto e repassa a origem como primeiro argumento. No Windows, o caminho do executável pode ser relativo ao manifesto. O processo valida a origem literalmente e só aceita, como argumento adicional opcional, `--parent-window=` seguido do identificador decimal da janela. O argumento de origem isolado não comprova que um processo local foi iniciado pelo Chrome. A confirmação nativa independente é obrigatória antes da assinatura.

Ao trocar a chave pública da extensão, alinhar ID, origem no manifesto nativo e constante `Origin` do host. O script de empacotamento verifica essa igualdade. O teste `NativeHostMatchesExtensionContract` confere o ID derivado da chave e a versão nativa exigida em `apps/extension/core.json`. A extensão 0.2.1 exige o Core 0.2.0 da loja. O canal de detecção fecha após a listagem e pode ser reaberto uma única vez em caso de interrupção transitória. A assinatura nunca é repetida automaticamente. A versão do protocolo é independente da versão do produto.

## Canal e limites

A extensão chama `chrome.runtime.connectNative("com.magnum.sign")` e mantém a mesma porta durante toda a operação. O Chrome fornece o enquadramento ao JavaScript. Um cliente de teste que usa streams diretamente antepõe a cada JSON UTF-8 um inteiro de 32 bits em ordem nativa, little-endian no Windows x64. O valor mede bytes do JSON, sem contar o cabeçalho. Não adicionar BOM, linha em branco ou mensagens de diagnóstico ao canal.

| Recurso | Limite do produto |
|---|---|
| Entrada JSON no Core | 1 a 786.432 bytes por mensagem |
| Saída JSON do Core | 1.000.000 bytes por mensagem |
| PDF de entrada | 8 a 33.554.432 bytes, até 1.000 páginas |
| Fragmento antes de Base64 | 393.216 bytes, salvo o último |
| PDF de saída | O motor admite até 34 MiB. O canal e a extensão aplicam teto adicional de 40 MiB |
| Assinaturas | Até 32 por PDF depois da nova revisão |
| Canal | Uma operação corrente, mensagens sequenciais, até 4.096 identificadores por processo |
| Validade da aprovação | Três minutos desde o preparo, conferidos com hora UTC e tempo monotônico |
| Processo | Temporizador de cinco minutos reiniciado antes de cada leitura do próximo cabeçalho, inclusive durante esperas pelo provedor |

O [contrato do Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) documenta limites de 1 MB de saída do host e 64 MiB de entrada no host. O cliente usa fragmentos nos dois sentidos. O serviço não grava o PDF em um caminho solicitado pelo cliente.

## Formato das mensagens

Exemplo de descoberta sem sessão

```json
{
  "protocolVersion": 1,
  "requestId": "07fd6d7e-1438-4c29-aa85-8d37b378f175",
  "action": "ping",
  "payload": {}
}
```

Resposta correspondente em um processo ocioso

```json
{
  "requestId": "07fd6d7e-1438-4c29-aa85-8d37b378f175",
  "success": true,
  "data": { "pong": true },
  "error": null,
  "errorCode": null,
  "operationStatus": "idle"
}
```

Cada solicitação tem um `requestId` UUID novo, não nulo e não vazio. O `sessionId` é outro UUID, emitido por `createSigningSession`, obrigatório para comandos de sessão. O cliente envia também `timestamp` ISO 8601 com fuso. Se presente, deve ficar a menos de cinco minutos da hora UTC do Core. Não é um carimbo confiável. Campos são sensíveis a maiúsculas, números usam o tipo JSON numérico, propriedades duplicadas ou desconhecidas são recusadas e a profundidade máxima do JSON é 12.

Com falha, `success` vale `false`, `data` vale `null` e o cliente recebe código técnico e mensagem segura em português. Um erro anterior à identificação da requisição pode ter `requestId: null`. Uma origem ou comprimento inválido encerra o canal sem executar o comando. Interrupção no meio do quadro não produz resposta parcial. Ao receber uma resposta sem identificação correspondente, interromper a operação.

## Comandos e transições

| Ação | Payload | Dados devolvidos em caso de sucesso |
|---|---|---|
| `ping` | Objeto vazio | `pong` |
| `getVersion` | Objeto vazio | `version` e `protocolVersion` |
| `getCapabilities` | Objeto vazio | `maxBytes`, `chunkBytes`, `platform`, `timestamp` e `pkcs11`. A última capacidade é falsa |
| `listCertificates` | Objeto vazio | Lista de `CertificateInfo`, sem adquirir a chave e sem consulta online |
| `getCertificateDetails` | `id` | `CertificateInfo` consultado localmente |
| `validateCertificate` | `id` e `online` opcional, falso por padrão | `CertificateInfo` atualizado |
| `createSigningSession` | `name`, `size`, `sha256` | `sessionId` e `chunkBytes`. Transição de `idle` para `receiving` |
| `appendDocumentChunk` | `index` crescente a partir de zero e `base64` | `received` com total acumulado. Passa a `received` somente depois do cabeçalho e SHA-256 conferidos |
| `preparePdf` | `certificateId`, `online`, `options` | `binding`, `info` com `pageCount`, `signatureCount` e `warnings`, `certificate` e `sha256`. Transição de `received` para `prepared` |
| `signPdf` | `binding` exato e `confirmed: true` | `verified: true` após assinatura e verificação. Passa de `prepared` a `signing` e depois a `verified` ou `failed` |
| `validatePdfSignature` | Objeto vazio | Em `received`, retorna `reports` relativos à entrada. Em `verified`, inclui também `certificate`, `sha256` e `size` da saída |
| `getOperationStatus` | Objeto vazio | `status` e bytes de entrada `received`. Não há processamento de consultas simultâneas durante o diálogo ou PIN |
| `readResultChunk` | `index` a partir de zero | Em `verified`, `index` e `base64` da parte solicitada |
| `cancelOperation` | Objeto vazio | `cleared: true`. Limpa os dados da sessão e volta a `idle` |
| `cleanupSession` | Objeto vazio | `cleared: true`. Limpa os dados da sessão e volta a `idle` |

O `id` do certificado é o SHA-256 hexadecimal do DER, distinto do `thumbprint` usado para comparação com o campo no PDF. Os demais campos informam nome e identificador mascarado quando existente, autoridade, série, validade, chave, algoritmo, políticas, provedor, tipo, aptidão e estados de cadeia e revogação. `canSign` pode ser verdadeiro com revogação inconclusiva para o modo ETSI. Ao preparar a assinatura, se a avaliação inicial em cache não confiar na cadeia ou não confirmar revogação, o Core tenta uma validação online automaticamente, mesmo que `online` seja falso. O resultado e a escolha efetiva de validação ficam vinculados à aprovação. A preparação AD-RB exige revogação verificada e identidade ICP-Brasil reconhecida.

Exemplo de objeto `options` para `preparePdf`

```json
{
  "page": 1,
  "x": 60,
  "y": 90,
  "width": 288,
  "height": 90,
  "rotation": 0,
  "basicIcp": true,
  "tsaUrl": null,
  "stamp": {
    "model": "classic",
    "logo": true,
    "brand": true,
    "showDocument": true,
    "showIssuer": true,
    "showDate": true,
    "monochrome": false,
    "opacity": 1,
    "align": "left",
    "reason": "",
    "location": ""
  }
}
```

A página começa em 1. O retângulo usa o canto inferior esquerdo e unidades originais do PDF, com recorte e escala física conferidos pelo motor. `rotation` representa a rotação total de visualização em 0, 90, 180 ou 270 graus. A aparência usa um dos modelos `classic`, `minimal`, `legal`, `premium`, alinhamento `left`, `center` ou `right`, opacidade de 0 a 1 e motivo e local com até 100 caracteres cada. O nome do documento contém somente um nome de PDF de até 200 caracteres, sem caminho.

## Confirmação e resultado

1. Calcular o SHA-256 do PDF integral. Criar uma sessão e enviar partes em Base64 padrão. A extensão compara cada confirmação com a quantidade exata de bytes enviada.
2. Para consultar um documento sem assinar, chamar `validatePdfSignature` em `received` e depois limpar a sessão. Esse caminho não acessa uma chave privada.
3. Para assinar, conferir o resultado de `preparePdf` e exibir os parâmetros ao titular. O Core armazena uma confirmação única derivada da sessão, pedido inicial com SHA-256, parâmetros, certificado, vencimento e aleatoriedade criptográfica. Tratar `binding` como opaco e não registrá-lo em logs. Se algo mudar, cancelar e criar outra sessão.
4. Somente após a autorização do usuário na extensão, enviar `signPdf`. O Core consome a confirmação antes de exibir o diálogo do Windows. A recusa ou falha não libera o mesmo vínculo para nova operação. Um mutex local impede duas assinaturas simultâneas na mesma sessão do Windows. A cadeia efetiva é reconferida antes do uso da chave. O próprio provedor pode solicitar PIN.
5. Ler `validatePdfSignature` e conferir cada `SignatureReport`. Os campos são `name`, `thumbprint`, `integrity`, `coversWholeDocument`, `revision`, `date`, `policy`, `timestamp`, `chain`, `revocation` e `legacySha1`. O nome identifica o campo PDF. `chain` assume `trusted`, `untrusted` ou `unknown`. `revocation` assume `good`, `revoked` ou `unknown`. Uma revisão anterior pode manter integridade sem cobrir os bytes de revisões posteriores. `legacySha1` identifica a verificação do formato antigo `adbe.pkcs7.sha1`. O resultado da nova assinatura deve ter esse campo falso. A integridade não comprova aceitação jurídica, vigência histórica ou conformidade integral.
6. Ler os blocos até o tamanho previsto e comparar o SHA-256 dos bytes remontados antes do download. Finalizar com `cleanupSession` e desconectar a porta.

## Limitações e tratamento de falhas

- `VERSION`, `JSON`, `REQUEST_ID`, `ACTION` e `INVALID_INPUT` apontam incompatibilidade, repetição ou parâmetros recusados. `SESSION`, `SEQUENCE`, `DIGEST`, `SIZE` e `RESPONSE_SIZE` indicam falha na sessão ou no transporte.
- `CONSENT`, `EXPIRED`, `CANCELLED`, `CERTIFICATE_CHANGED`, `CERTIFICATE_BLOCKED`, `REVOCATION_UNKNOWN` e `BUSY` pedem nova conferência. Não iniciar nova tentativa de assinatura ou PIN automaticamente.
- `PDF_SIGNATURE_FORMAT` identifica uma assinatura anterior cujo formato o Core ainda não lê. `PDF_PRIOR` indica falha na conferência da assinatura de uma revisão. Ambos impedem nova assinatura, assim como `PDF_RESTRICTED`, `PDF_MODIFIED`, `PDF_VERIFY` e `INVALID_RESULT`. Consulte [o motor PDF](PADES.md) para limites e validação parcial e [os certificados](CERTIFICADOS.md) para problemas de token e provedor.
- O carimbo é opcional. O endereço deve usar HTTPS público na porta 443, com nome DNS ASCII ou punycode, sem credenciais, fragmentos ou espaços crus. A solicitação não usa proxy nem redirecionamentos. A conexão seleciona um endereço DNS público e fixa esse IP no socket para a operação. A autoridade recebe o resumo da assinatura e um nonce. A verificação exige [RFC 3161](https://www.rfc-editor.org/rfc/rfc3161.html), SHA-256, SHA-384 ou SHA-512, uso exclusivo e crítico de assinatura de tempo, confiança no Windows e revogação disponível. Verificação dos carimbos incorporados usa o cache local. `TSA_URL` e `TSA_FAILED` interrompem uma nova assinatura, sem retorno automático ao modo básico. Um carimbo anterior inválido é informado separadamente da integridade.
- O identificador [SigningCertificateV2](https://www.rfc-editor.org/rfc/rfc5035.html) é conferido pelo hash e, quando presentes, emissor e série. Se houver restrições adicionais de caminho ou políticas nesse atributo, o relatório de cadeia e revogação é inconclusivo.
- O canal é síncrono. Encerrar a conexão não garante interromper uma chamada já entregue ao provedor. O usuário pode cancelar no próprio diálogo nativo. Se a comunicação for perdida no meio da assinatura, tratar o resultado como incerto e conferir o documento antes de recomeçar. A recuperação temporária na extensão não reabre o processo anterior nem reaproveita a autorização.
- Os testes de `MagnumSign.Protocol.Tests` usam streams em memória e certificados efêmeros. O ensaio separado `scripts/test-installed.ps1` instala o MSI temporariamente e confere duas assinaturas de teste pelo canal real do Chrome. Ele não solicita uma operação privada do provedor. Veja o [relatório de compatibilidade](COMPATIBILIDADE.md).

