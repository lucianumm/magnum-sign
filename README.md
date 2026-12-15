<p align="center">
  <a href="https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603"><img src="https://img.shields.io/badge/Apoiar_o_projeto-Doar_pela_Stripe-635BFF?style=for-the-badge&amp;logo=stripe&amp;logoColor=white&amp;labelColor=101E35" alt="Apoiar o projeto · Doar pela Stripe"></a><br>
  <sub>Doação opcional e anônima para o público. A Stripe e a Lumen Axis podem identificar o doador.</sub>
</p>

<p align="center"><img src="apps/extension/public/icons/emblema.png" width="86" alt="Emblema do Magnum Sign"></p>
<h1 align="center">Magnum Sign</h1>
<p align="center">
  <strong>Assine e confira PDFs no Windows com seu certificado digital.</strong><br>
  Posicione o selo, revise o documento e salve uma cópia assinada. O PDF fica no computador.<br>
  Gratuito e de código aberto · Lumen Axis
</p>

<p align="center">
  <a href="https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Desktop-0.3.0-x64.msi"><img src="https://img.shields.io/badge/Baixar_Desktop_0.3.0-Windows_x64-F1C76D?style=for-the-badge&amp;labelColor=10213C" alt="Baixar Desktop 0.3.0 para Windows x64"></a>
  <a href="https://github.com/lucianumm/magnum-sign/releases/tag/v0.3.0"><img src="https://img.shields.io/badge/Vers%C3%B5es_e_SHA--256-183455?style=for-the-badge&amp;logo=github&amp;logoColor=white" alt="Versões e SHA-256"></a>
</p>
<p align="center">
  <a href="docs/MANUAL.md">Manual</a> · <a href="docs/COMPATIBILIDADE.md">Compatibilidade</a> · <a href="docs/PRIVACIDADE.md">Privacidade</a> · <a href="https://github.com/lucianumm/magnum-sign/issues">Suporte</a> · <a href="LICENSE">AGPLv3</a>
</p>

<p align="center">
  <a href="https://github.com/lucianumm/magnum-sign/actions/workflows/windows.yml"><img src="https://github.com/lucianumm/magnum-sign/actions/workflows/windows.yml/badge.svg?branch=main" alt="Compilação no Windows"></a>
  <img src="https://img.shields.io/badge/C%23-.NET_10-512BD4?logo=dotnet&amp;logoColor=white" alt="C# e .NET 10">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React_19-10213C?logo=react" alt="React 19">
  <img src="https://img.shields.io/badge/PDF-PAdES-146B58" alt="Assinaturas PDF PAdES">
</p>

| Plataforma | Linguagens e tecnologias |
| --- | --- |
| [Aplicativo Windows](apps/desktop) | C# · .NET 10 · Windows Forms · WebView2 |
| [Editor e extensão](apps/extension) | TypeScript · React 19 · Tailwind CSS 4 · PDF.js · Vite · Manifest V3 |
| [Assinatura e verificação](apps/native-host) | iText .NET · Bouncy Castle · PAdES · SHA-256 · CNG/CSP · RFC 3161 opcional |
| [Instalação](installer) e [automação](.github/workflows/windows.yml) | PowerShell · WiX · GitHub Actions · xUnit · Vitest · Playwright · Python e pyHanko |

## Qual arquivo baixar?

| Para quem quer | Instalação |
| --- | --- |
| **Assinar sem extensão** | [Baixar o Desktop 0.3.0 para Windows x64](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Desktop-0.3.0-x64.msi). Execute o MSI e abra **Magnum Sign Desktop** no menu Iniciar. O Core já vem incluído. |
| **Usar o Chrome** | Adicione a [extensão da Chrome Web Store](https://chromewebstore.google.com/detail/dkjhpbkpaheohnigmlkplbbgdpcjjamh) e instale o [Core 0.2.0 para Chrome](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Core-Chrome-0.2.0-x64.msi). As extensões 0.2.0 e 0.2.1 da loja usam esse mesmo MSI. Quem já instalou esse Core pode mantê-lo. |
| **Usar a edição experimental anterior** | O [assistente 0.2.0](https://github.com/lucianumm/magnum-sign/releases/tag/v0.2.0) usa a extensão carregada manualmente e um Core com ID próprio. A troca pelo Core da loja desativa a conexão dessa edição. |

**A extensão está desconectada?** O Core experimental 0.1.3 ou 0.2.0 só autoriza a cópia antiga. Salve seus PDFs, instale o MSI para Chrome acima com seu usuário do Windows e clique em **Atualizar certificados**. Confira as [instruções de conexão](docs/MANUAL.md#extensão-da-chrome-web-store).

O Desktop usa o [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) 140 ou posterior. A extensão requer Chrome 140 ou posterior. Ambas as edições usam Windows x64 e aceitam certificados A1 e dispositivos A3 compatíveis com o Windows. Os instaladores ainda não têm assinatura Authenticode. Confira o [SHA-256 dos arquivos](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/SHA256SUMS.txt).

![Editor do Magnum Sign com o selo posicionado sobre um PDF de demonstração](docs/loja/02-editor.png)

## Como assinar

Abra um PDF de até 32 MB. No Chrome, você também pode usar um PDF disponível por HTTPS na aba atual. Escolha **Adicionar assinatura** e arraste o selo. Confira os dados em **Revisar e assinar**. Autorize no Windows apenas se concordar com a operação e use **Salvar PDF assinado**. Guarde o original.

- Assinatura incremental com SHA-256. Quando a integridade e as permissões permitem, você pode adicionar assinaturas e sobrepor selos com fundo transparente.
- Certificados A1 e dispositivos A3 que o Windows reconhece via CNG ou CSP, conforme a compatibilidade do provedor.
- O PDF permanece no computador. As verificações de cadeia e revogação podem consultar a autoridade certificadora. Um serviço de tempo configurado pelo usuário recebe o resumo da assinatura.
- O [VALIDAR do ITI](https://validar.iti.gov.br/) oferece a conferência externa do documento escolhido pelo usuário. A verificação local tem limites e o programa não possui homologação do ITI.

Leia [Compatibilidade](docs/COMPATIBILIDADE.md), [Certificados](docs/CERTIFICADOS.md) e [PAdES](docs/PADES.md) para conhecer os limites técnicos e os perfis suportados.

## Desenvolvimento e código correspondente

O Desktop e o Chrome compartilham o editor em `apps/extension` e o motor em `apps/native-host`. O Desktop carrega o editor incluído no executável e chama o motor no mesmo processo. No Chrome, a extensão conversa com o Core por [Native Messaging](docs/PROTOCOLO.md). A tag [v0.3.0](https://github.com/lucianumm/magnum-sign/tree/v0.3.0) contém os fontes dos dois instaladores.

### Compilar o Desktop

Use Windows x64, PowerShell 7.3 ou superior, o SDK .NET do [global.json](global.json) e Node.js 26 com npm. Execute na raiz do repositório.

```powershell
npm.cmd ci --prefix apps/extension --ignore-scripts --no-fund
./scripts/desktop.ps1 -Stage artifacts/desktop
```

O MSI e o arquivo com seu SHA-256 ficam em `artifacts/desktop`. Para repetir a compilação, indique uma nova pasta de saída.

### Compilar a extensão e o Core

No Windows x64, use PowerShell 7.3 ou posterior, .NET SDK 10, Node.js 26 com npm e Python 3.12. A preparação inicial obtém dependências e um navegador de teste. Na raiz do projeto execute os comandos abaixo.

```powershell
python -m venv artifacts/venv
& ./artifacts/venv/Scripts/python.exe -m pip install pyHanko==0.38.2
$python = (Resolve-Path ./artifacts/venv/Scripts/python.exe).Path
./scripts/build.ps1 -Python $python -PrepararNavegador -Stage artifacts/chrome
```

O script compila o editor, executa as verificações e produz o MSI em `artifacts/chrome/instalador`. Consulte o [fluxo de testes](tests/FLUXO.md) e as [instruções de publicação](docs/PUBLICACAO.md).

## Licença e suporte

Copyright © 2026 Lumen Axis. Código original distribuído sob [GNU AGPL versão 3](LICENSE), sem garantia. Consulte os [avisos](NOTICE) e [licenças de terceiros](docs/LICENCAS.md).

Relate problemas em [Issues](https://github.com/lucianumm/magnum-sign/issues). Informe versão e mensagem de erro. Não publique documentos, dados de certificados, nomes de titulares, senhas, chaves ou PINs.
