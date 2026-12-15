# Publicação do Magnum Sign

O lançamento [v0.3.0](https://github.com/lucianumm/magnum-sign/releases/tag/v0.3.0) oferece dois instaladores por usuário. O Desktop 0.3.0 abre no Windows com o Core integrado. O Core separado 0.2.0 registra o host das extensões 0.2.0 e 0.2.1 da Chrome Web Store. O assistente experimental da tag v0.2.0 usa uma origem diferente.

## Pacotes para Windows

- O [README](../README.md) descreve as compilações. O script `scripts/desktop.ps1` embute a interface local no aplicativo, instala um atalho no menu Iniciar e confere os arquivos extraídos do MSI. O pacote Desktop não registra um host no Chrome.
- Para a loja, use o MSI do Core produzido em `instalador`. O lançamento identifica o arquivo como `Magnum-Sign-Core-Chrome-0.2.0-x64.msi`. Compare o SHA-256 com o relatório de inspeção. Mantenha o caminho de download acessível pela página da versão da extensão.
- A extensão compara a versão do Core com a definida em `apps/extension/core.json`. O mesmo arquivo identifica o lançamento que hospeda o MSI e o ID autorizado. Para a transição entre as duas edições 0.2.0, o MSI admite substituir a instalação anterior de mesma versão. O aviso ICE61 é esperado apenas nessa migração. Na próxima versão do Core, remova `AllowSameVersionUpgrades` e o tratamento específico em `scripts/verify-installer.ps1`. O Desktop tem seu próprio código de atualização.

## Identidade e pacote do Chrome

1. O item da Chrome Web Store tem ID `dkjhpbkpaheohnigmlkplbbgdpcjjamh`. A atualização 0.2.1 usa o mesmo item da 0.2.0. Confira o estado no [painel do desenvolvedor](https://chrome.google.com/webstore/devconsole/). Aprovação da loja e validação de uma assinatura não significam homologação do software pelo ITI.
2. A chave pública de **Pacote** está no manifesto. A origem única do host e do MSI deve corresponder à chave. Para vincular outro item, use `./scripts/identity.ps1 -Id $id -PublicKey $chavePublica -WhatIf` e depois execute sem `-WhatIf`. Nunca inclua chaves privadas. Consulte a [documentação da chave pública](https://developer.chrome.com/docs/extensions/reference/manifest/key).
3. Para cada atualização, aumente a versão da extensão no manifesto e nos arquivos do npm. Confira as referências do assistente local. Para uma mudança do Core, atualize também o contrato, `apps/native-host/Directory.Build.props`, o MSI, os locks e o endereço de download. Confira as versões e o ID com os testes.
4. Após a compilação, execute `./scripts/store.ps1 -Stage artifacts/chrome`. Para o item existente, envie apenas `Chrome-Web-Store/Magnum-Sign-Chrome-Web-Store-0.2.1.zip` na aba **Pacote** do painel. O manifesto fica na raiz e inclui a chave pública do item. O parâmetro `-Rascunho` serve apenas para o cadastro inicial de outro item.
5. Confira a [ficha da loja](LOJA.md), as permissões e a versão. Para testar a atualização, abra o ZIP extraído no perfil de teste do Chrome e confira a detecção, a atualização da lista e a conexão após recarregar. Use o Core publicado em v0.3.0. Envie para revisão conforme o [procedimento de atualização](https://developer.chrome.com/docs/webstore/update).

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
