# Teste de integração da extensão com transcrição .NET

O teste usa a extensão já compilada em um perfil temporário do Chrome for Testing. Ele exercita a interface, a janela flutuante, o PDF.js, o armazenamento temporário e a API de downloads. Os dados das respostas vêm do motor real de assinatura executado antes do navegador. A substituição de `chrome.runtime.connectNative` vale apenas durante este ensaio, nas páginas da extensão no perfil de teste. Não existe caminho de teste na extensão distribuída.

## O que o teste verifica

1. `BrowserTranscriptTests.cs` usa `Protocol.Handle` com uma credencial ECDSA P-256 efêmera e consentimento controlado. O ensaio constrói um PDF local, divide o conteúdo em vários blocos e verifica assinaturas CMS reais. Cada cenário recebe sessão e vínculo próprios. A credencial de desenvolvimento é autossinada. Sua elegibilidade para assinatura é simulada.
2. A variável opcional `MAGNUM_FLOW_FIXTURE` habilita a gravação do JSON local de teste. Ele contém o PDF original, o certificado público de teste, os dados de revisão e os blocos assinados. A chave privada permanece no processo de teste e é descartada. Mantenha esse arquivo fora da distribuição.
3. `apps/extension/e2e/fluxo.mjs` inicializa o Chrome isolado e confere o ID da extensão, a versão do Core e o identificador de uso exclusivo para teste. O adaptador confere a ordem dos blocos, a identidade, o SHA-256, a geometria, as opções, o vínculo da aprovação, a sequência das mensagens e a presença de um clique explícito. As únicas diferenças aceitas nas coordenadas são resíduos de ponto flutuante menores que 0,0001 unidade do PDF.
4. O teste cobre a inspeção sem assinatura, o cancelamento na revisão, a recusa do consentimento no provedor de teste, a aprovação, a leitura do resultado, a restauração, a ampliação e a rotação da visualização. O arquivo salvo por `chrome.downloads` precisa manter o prefixo original e o mesmo SHA-256 do resultado verificado pelo Core. O histórico precisa permanecer vazio.
5. Em duas sessões adicionais, o adaptador altera um byte na transferência ou simula desconexão ao assinar. Não pode haver saída, segunda chamada de assinatura ou reenvio automático após recarregar a extensão.

## Execução em PowerShell 7

Use Windows x64 com o SDK .NET 10 e Node compatível com o projeto. Na raiz do monorepo, com as dependências restauradas, execute os comandos em sequência. Se uma etapa falhar, pare e corrija a causa antes de usar os artefatos anteriores.

```powershell
$env:MAGNUM_FLOW_FIXTURE = Join-Path (Get-Location) 'artifacts/fluxo.json'
$env:MAGNUM_SHOTS = Join-Path (Get-Location) 'artifacts/ui'
dotnet test apps/native-host/MagnumSign.Protocol.Tests -c Release --no-restore --filter 'FullyQualifiedName~BrowserTranscriptTests'
Push-Location apps/extension
try {
    npm.cmd run build
    npx.cmd playwright install chromium --no-shell
    npm.cmd run test:flow
} finally {
    Pop-Location
}
```

Uma execução completa de `dotnet test` com a variável definida também gera os dados necessários. Para repetir com uma cópia específica da compilação, aponte `MAGNUM_FLOW_DIST` para uma pasta contendo `manifest.json`. Use a versão do Core indicada em `apps/extension/core.json` e a chave pública da loja. Cada execução abre um perfil novo, sem acessar o navegador pessoal. O Playwright remove os downloads temporários ao encerrar o perfil.

## Alcance dos resultados

A transcrição contém resultados de operações já executadas. O teste não instala o MSI, não abre o canal nativo do Chrome com o executável, não aciona um token e não consulta os certificados da pessoa usuária. A aprovação no navegador é exercitada contra a resposta gravada. O diálogo do Windows, o middleware, o controle de PIN e uma assinatura ao vivo com certificado ICP-Brasil continuam a exigir ensaios próprios. Este teste não demonstra conformidade ICP-Brasil nem homologação pelo ITI.

## Conexão com o Windows

O teste unitário `apps/extension/tests/connection.test.ts` simula os eventos de uma porta em memória. Confere a versão independente da extensão, a recusa da origem, o Core ausente ou antigo, a lista vazia e o limite de uma nova tentativa para leituras interrompidas.

O fluxo de Windows em `.github/workflows/windows.yml` usa um ambiente descartável no envio para main ou na execução manual. Antes de instalar, `e2e/installation.mjs` exige o diagnóstico correto e o link do MSI da loja. Depois de instalar e após o reparo, `e2e/host.mjs` usa a porta nativa real, reabre a extensão e confere as duas revisões de um PDF de ensaio. Nenhum campo de certificado é registrado.

O script `scripts/test-installed.ps1` recusa uma máquina que já tenha o Core. Em uma máquina descartável, o parâmetro opcional `-MsiAnterior` permite reproduzir a migração de um MSI experimental conhecido (0.1.0, 0.1.3 ou 0.2.0). A integração contínua testa a instalação limpa e a migração de mesma versão 0.2.0, com validação de SHA-256 do ZIP e do MSI antigos.
