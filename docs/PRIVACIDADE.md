# Privacidade do Magnum Sign

A Lumen Axis é responsável pela distribuição do Magnum Sign. Esta política abrange o aplicativo Desktop, a extensão para Google Chrome e o Core para Windows. Atualização de 14 de dezembro de 2026.

O Magnum Sign processa documentos para visualização, assinatura e conferência no computador. Não há conta, análise de uso, envio automático de PDFs, cópia em nuvem ou armazenamento de PIN e chaves privadas pelo produto.

## Aplicativo Desktop

O Desktop usa o editor incluído no aplicativo e o Microsoft Edge WebView2 para exibi-lo. O programa mantém o PDF aberto e a cópia assinada em memória durante a sessão da janela. Ao fechar a janela, a sessão termina. Somente uma ação de salvamento cria a cópia do PDF escolhida pelo usuário. O Desktop não consulta abas do navegador.

O perfil do WebView2 fica em `%LOCALAPPDATA%\Lumen Axis\Magnum Sign Desktop\Perfil`. As configurações e, por opção, até 100 registros de operações ficam no armazenamento local desse perfil. O histórico contém nome do arquivo, data, oito dígitos finais do identificador e resultado. Para removê-lo, use **Configurações → Histórico local**. Para excluir todo o perfil, feche o aplicativo e remova essa pasta. Desinstalar o MSI pode preservar o perfil. Os arquivos que você salvou permanecem no destino escolhido.

As regras sobre o certificado público no PDF, consultas às autoridades, carimbo de tempo, links externos e doação aplicam-se às duas edições.

## Dados tratados na extensão

- A extensão consulta certificados públicos e dados do Windows, inclusive nomes, emissores, identificadores e validade. O Core aciona o provedor da chave instalada. O PIN pertence ao fluxo de autenticação do dispositivo.
- O PDF assinado contém certificado público e evidências de assinatura. Destinatários podem extrair dados pessoais do certificado mesmo se o CPF ou CNPJ tiver sido mascarado ou omitido no selo.
- Preferências declaradas, como motivo, local, autoridade de tempo e identificador do certificado preferencial, ficam em chrome.storage.local até alteração ou remoção. Não inclua credenciais, segredos ou dados desnecessários nessas opções.
- Um arquivo por perfil fica cifrado em IndexedDB para recuperação, com AES-GCM e chave em chrome.storage.session. Nome, posição, visualização, seleção, estado e relatório ficam na memória da sessão do navegador. A recuperação dura 30 minutos desde a última gravação. A passagem para outra janela ou a preparação da assinatura pode renovar a cópia quando restam menos de cinco minutos. O resultado substitui o original na recuperação. O alarme depende da execução do Chrome. Na reinicialização, o programa remove o material cifrado órfão. Fechar o PDF ou limpar a sessão antecipa a exclusão. Não há garantia de apagamento físico em memória virtual, backups ou sistemas de arquivos.
- Por opção, até 100 operações concluídas ficam em armazenamento local da extensão com nome do arquivo, data, oito dígitos finais do identificador e resultado. Sequências semelhantes a documentos fiscais são omitidas do nome. Não inclua dados pessoais no nome do arquivo. Exclua registros nas configurações. Desabilitar o recurso interrompe novos registros.
- Downloads e registros do navegador permanecem sob controle do usuário. Desinstalar o Core não apaga documentos nem dados locais da extensão.

## Comunicações externas

Uma solicitação expressa de PDF da aba atual refaz a leitura HTTPS no endereço aberto, sem cookies, sem redirecionamento e sem envio do conteúdo local. Ao preparar uma assinatura, o Core tenta automaticamente consultar emissores, LCR e OCSP pelos mecanismos do Windows quando a cadeia local ou a revogação não puder ser confirmada. A opção de consulta online nas configurações inicia essa validação online desde o começo. Os serviços consultados podem observar endereço IP, horário e metadados próprios; o PDF não é enviado a eles. O serviço RFC 3161 configurado recebe um resumo criptográfico da assinatura, algoritmo e nonce. Sua cadeia também precisa de validação online. O botão VALIDAR abre o portal do ITI, onde o usuário decide se deseja fornecer o arquivo.

## Uso limitado e serviços opcionais

O uso de dados obtidos pelas APIs do Chrome se limita a abrir, assinar, verificar, salvar e recuperar o PDF escolhido, gerenciar certificados e aplicar preferências. A Lumen Axis segue a [Política de Dados do Usuário da Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), inclusive as regras de uso limitado. Não vendemos dados, não os usamos para publicidade, análise de crédito ou treinamento de modelos e não recebemos o conteúdo de suas abas e documentos. A extensão não lê o histórico de navegação.

O apoio é opcional e não altera as funcionalidades. A doação é anônima para o público. Não divulgamos o nome dos doadores. O link externo abre o checkout da Lumen Axis na Stripe, sem enviar PDF, certificado, nome do arquivo ou identificador da operação. A extensão não lê as informações de pagamento nem recebe confirmação da doação. A Stripe pede e-mail e dados de pagamento. A Stripe e a Lumen Axis podem identificar o doador pelos dados da transação, tratados para cobrança, prevenção a fraude, atendimento e obrigações aplicáveis. Consulte a [política da Stripe](https://stripe.com/br/privacy).

Ao acessar repositório, documentação, downloads ou suporte externos, você também interage com o [GitHub](https://docs.github.com/pt/site-policy/privacy-policies/github-general-privacy-statement). O portal [VALIDAR](https://validar.iti.gov.br/) recebe o documento apenas se você decidir submetê-lo diretamente.

## Controle e contato

Você pode limpar a sessão em Configurações → Segurança, apagar registros em Histórico local ou remover a extensão para excluir suas preferências. Apague as cópias baixadas separadamente. Para falar sobre privacidade, suporte ou o exercício de direitos, abra um [pedido de contato com a Lumen Axis](https://github.com/lucianumm/magnum-sign/issues/new). Esse canal é público. Não inclua dados pessoais, certificados, PDFs, comprovantes, segredos, chaves ou PIN. Se precisar tratar dados pessoais, peça um canal reservado.
