# Preparar publicação no Chrome

A versão 0.2.0 é distribuída como edição local no [GitHub](https://github.com/lucianumm/magnum-sign). Ela usa um ID de desenvolvimento. A extensão e o MSI de produção devem usar o ID atribuído ao item da Chrome Web Store. A aprovação de uma assinatura pelo ITI não é uma aprovação do software. Consulte a [ficha da extensão](LOJA.md).

## Identidade e pacote

1. Manter o código correspondente sob AGPLv3, o contato da Lumen Axis e os links de suporte, privacidade e downloads. Confirmar as normas do ITI e concluir os ensaios do [relatório de compatibilidade](COMPATIBILIDADE.md).
2. No Windows, executar o build descrito no [README](../README.md). O arquivo que termina em `-extensao.zip` contém `manifest.json` na raiz. Não enviar o ZIP de instalação do Windows, o código-fonte, MSI, transcrições de teste, PDFs ou chaves ao painel. O ZIP desta entrega serve para avaliação local e ainda usa o ID de desenvolvimento.
3. O responsável autorizado deve criar o item no [painel do desenvolvedor](https://chrome.google.com/webstore/devconsole/) e enviar a extensão como rascunho, sem publicar. Consultar o fluxo oficial para [preparar a extensão](https://developer.chrome.com/docs/webstore/prepare) e [fixar a chave pública](https://developer.chrome.com/docs/extensions/reference/manifest/key). Para o primeiro envio, usar o arquivo com final `-rascunho.zip` criado por `./scripts/store.ps1 -Stage artifacts/release-0.2.0`, sem a chave de desenvolvimento. Obter a chave pública em Pacote. Usar `./scripts/identity.ps1 -Id $id -PublicKey $chavePublica -WhatIf` e, depois de conferir o ID, rodar sem `-WhatIf` para atualizar o manifesto, o host e a origem. Não registrar chave privada no repositório.
4. O identificador do Chrome deriva dos primeiros 16 bytes de SHA-256 do DER da chave pública, representando cada nibble por uma letra de a até p. Confira o ID do painel carregando a compilação local em um perfil de teste. O ID atual é `hjiancocgeeaojdejlandaaddpbppdmh`.
5. Conferir a única entrada de `installer/com.magnum.sign.json` e a constante `Origin` em `apps/native-host/MagnumSign.Host/Program.cs`. Usar exatamente a origem da loja com a barra final. Não autorizar curingas nem manter em paralelo o ID de desenvolvimento em um pacote de produção. O empacotador e os testes falham se essas identidades divergirem.
6. Reservar uma versão posterior à de avaliação para o MSI da loja. Aumentar a versão nos manifestos, em `apps/extension/package.json`, no lock npm, em `apps/native-host/Directory.Build.props` e em `installer/Product.wxs`. Atualizar documentação, regenerar os locks internos com `dotnet restore MagnumSign.slnx --force-evaluate`, revisar as diferenças e executar o build completo. Revisar também os links de lançamento em NOTICE e LICENCAS, a versão do assistente local e as instruções de instalação. A loja deve oferecer o MSI do Core vinculado à loja em vez do assistente de instalação da edição local. O contrato atual exige a mesma versão de três componentes nos dois lados. Planejar a atualização simultânea da extensão e do Core para evitar falhas de conexão durante uma mudança de versão.

## Permissões e privacidade

| Permissão | Uso restrito |
|---|---|
| nativeMessaging | Iniciar o host autorizado sob demanda e trocar comandos do assinador |
| storage | Guardar preferências, metadados de recuperação e histórico optativo |
| alarms | Remover material de recuperação vencido |
| downloads | Salvar apenas o PDF verificado mediante ação do usuário |
| activeTab | Obter o PDF da aba atual após clique, quando a origem e o navegador permitirem |

A extensão não injeta scripts em páginas abertas. O PDF.js, o worker, os codecs WebAssembly, as fontes e os estilos são empacotados. A política da extensão permite HTTPS para a leitura solicitada do PDF aberto. Não há permissão permanente para todos os sites. A janela do provedor de chave é independente do Chrome.

Revisar a declaração de finalidade única, permissões e uso de dados com a [política de dados da loja](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), inclusive para processamento local. Conferir o endereço público da [política de privacidade](PRIVACIDADE.md) em HTTPS, explicar o tratamento de dados de certificados públicos, informar as consultas opcionais e manter um endereço de suporte. Usar capturas sem informações pessoais e identificar dados de demonstração. Não alegar certificação oficial.

## Assinatura de código e lançamento

A versão de avaliação não pede nem acessa certificados de assinatura de código. Quando a empresa tiver uma credencial apropriada, usar [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool) ou um serviço empresarial autorizado de assinatura em pipeline protegido. Selecionar explicitamente a identidade de código, SHA-256 e carimbo compatível. Assinar o executável publicado **antes** de construir o MSI e assinar o MSI **antes** da inspeção e da geração dos hashes. Verificar ambas as assinaturas com a política Authenticode. Não usar o certificado pessoal de assinatura de documentos para essa finalidade.

Gerar o pacote novamente com os hashes finais, testar instalação nova, atualização, reparo, remoção e recuperação. Fornecer o Core em canal seguro da organização. Rever textos, instruções de instalação, país de distribuição e notas para os revisores. O envio à análise e a publicação exigem decisão do responsável pela conta. Seguir o [procedimento de publicação](https://developer.chrome.com/docs/webstore/publish).
