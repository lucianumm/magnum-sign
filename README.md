<p align="center"><img src="apps/extension/public/icons/emblema.png" width="84" alt="Emblema do Magnum Sign"></p>

# Magnum Sign

**Assinador gratuito de PDFs para Google Chrome e Windows x64, desenvolvido pela Lumen Axis.** Abra o arquivo, escolha um certificado do Windows e posicione o selo na página. O Core solicita a autorização no computador e devolve uma cópia assinada.

[Baixar a versão 0.2.0](https://github.com/lucianumm/magnum-sign/releases/tag/v0.2.0) · [Manual do usuário](docs/MANUAL.md) · [Privacidade](docs/PRIVACIDADE.md) · [Suporte](https://github.com/lucianumm/magnum-sign/issues)

![Tela do editor com um documento de demonstração](docs/loja/02-editor.png)

## Como instalar

Esta é a edição local de avaliação. Requer Windows x64, Google Chrome 140 ou superior e um certificado disponível no Windows para assinar. O instalador e o Core ainda não possuem assinatura de código Authenticode. Confira a origem e o SHA-256 publicados no lançamento. Respeite os avisos de segurança do sistema.

1. Feche o editor. Execute **Instalar-Magnum-Sign-0.2.0.exe** e escolha **Instalar** ou **Atualizar**.
2. Para esta edição, em `chrome://extensions`, ative o modo do desenvolvedor e use **Carregar sem compactação**. Selecione a pasta `extensao` que o assistente preparou. Se usava uma versão anterior, selecione a nova pasta.
3. Confira a versão da extensão e o estado **Conectado**. O Core e a extensão precisam ser da mesma edição e versão. O ZIP alternativo de instalação inclui o MSI, a extensão e a documentação.

A distribuição local utiliza um identificador de desenvolvimento. A futura versão da Chrome Web Store precisará do Core correspondente ao identificador da loja.

## Como assinar

Abra um PDF de até 32 MB ou use um PDF disponível por HTTPS na aba atual. Escolha **Adicionar assinatura** e arraste o selo. Confira os dados em **Revisar e assinar**. Autorize no Windows apenas se concordar com a operação e use **Salvar PDF assinado**. Guarde o original.

- Assinatura incremental com SHA-256. Quando a integridade e as permissões permitem, você pode adicionar assinaturas e sobrepor selos com fundo transparente.
- Certificados A1 e dispositivos A3 que o Windows reconhece via CNG ou CSP, conforme a compatibilidade do provedor.
- O PDF permanece no computador. As verificações de cadeia e revogação podem consultar a autoridade certificadora. Um serviço de tempo configurado pelo usuário recebe o resumo da assinatura.
- O [VALIDAR do ITI](https://validar.iti.gov.br/) oferece a conferência externa do documento escolhido pelo usuário. A verificação local tem limites e o programa não possui homologação do ITI.

Leia [Compatibilidade](docs/COMPATIBILIDADE.md), [Certificados](docs/CERTIFICADOS.md) e [PAdES](docs/PADES.md) para conhecer os limites técnicos e os perfis suportados.

## Apoie o projeto

[Doar pela Stripe](https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603) é opcional. A doação é anônima para o público. A Stripe pede o e-mail e processa o pagamento para a Lumen Axis. Ambas podem identificar o doador. O aplicativo não recebe os dados da transação.

## Desenvolvimento e código correspondente

A extensão MV3 usa React, TypeScript, PDF.js e recursos locais em `apps/extension`. O [protocolo Native Messaging](docs/PROTOCOLO.md) conecta a extensão ao Core .NET 10 para Windows em `apps/native-host`. Os instaladores estão em `installer`. Cada versão tem uma etiqueta Git com os fontes, recursos e scripts correspondentes.

No Windows x64, use PowerShell 7.3 ou posterior, .NET SDK 10, Node.js 26 com npm e Python 3.12. A preparação inicial obtém dependências e um navegador de teste. Na raiz do projeto execute os comandos abaixo.

```powershell
python -m venv artifacts/venv
& ./artifacts/venv/Scripts/python.exe -m pip install pyHanko==0.38.2
$python = (Resolve-Path ./artifacts/venv/Scripts/python.exe).Path
./scripts/build.ps1 -Python $python -PrepararNavegador -Stage artifacts/release-0.2.0
./scripts/build-local-setup.ps1 -Release artifacts/release-0.2.0 -Test
```

O primeiro script compila, testa, verifica as dependências e os arquivos do MSI e gera a distribuição. O segundo cria o instalador local em `artifacts/local-setup`. O teste do instalador só confere os recursos em uma pasta de ensaio. A instalação real é separada. Veja [fluxo de testes](tests/FLUXO.md) e [publicação](docs/PUBLICACAO.md).

## Licença e suporte

Copyright © 2026 Lumen Axis. Código original distribuído sob [GNU AGPL versão 3](LICENSE), sem garantia. Consulte os [avisos](NOTICE) e [licenças de terceiros](docs/LICENCAS.md).

Relate problemas em [Issues](https://github.com/lucianumm/magnum-sign/issues). Informe versão e mensagem de erro. Não publique documentos, dados de certificados, nomes de titulares, senhas, chaves ou PINs.
