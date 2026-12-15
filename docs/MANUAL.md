# Magnum Sign | Assinador Digital

Escolha a edição conforme o lugar onde você abre os documentos. As duas usam o mesmo motor de assinatura e os certificados disponíveis no Windows.

## Aplicativo para Windows x64

1. Baixe o [Magnum Sign Desktop 0.3.0](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Desktop-0.3.0-x64.msi). Confira a origem e o [SHA-256](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/SHA256SUMS.txt). O MSI ainda não possui assinatura de código Authenticode.
2. Execute o MSI com seu usuário do Windows. Abra **Magnum Sign Desktop** pelo menu Iniciar. O editor e o Core estão incluídos. O aplicativo usa o [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) 140 ou posterior para exibir a interface. Se o aplicativo avisar que falta esse componente, instale ou atualize o Runtime da Microsoft e abra o programa novamente.
3. Escolha **Selecionar documento** ou arraste o PDF para a janela. Após a assinatura, use **Salvar PDF assinado**. Escolha um nome livre para a nova cópia. Salve antes de fechar a janela, pois o Desktop mantém a sessão somente em memória.
4. Para reparar ou desinstalar, feche o aplicativo e procure **Magnum Sign Desktop** nos aplicativos instalados do Windows. As preferências e o histórico opcional ficam no perfil local descrito na [política de privacidade](PRIVACIDADE.md).

## Extensão da Chrome Web Store

1. Adicione o [Magnum Sign](https://chromewebstore.google.com/detail/dkjhpbkpaheohnigmlkplbbgdpcjjamh) ao Chrome 140 ou posterior. Em chrome://extensions, confira o ID da loja `dkjhpbkpaheohnigmlkplbbgdpcjjamh`. Se houver uma cópia experimental com outro ID, desative essa cópia.
2. As versões 0.2.0 e 0.2.1 da loja usam o [Core 0.2.0 para Chrome no Windows x64](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Core-Chrome-0.2.0-x64.msi). Se já usa esse MSI, mantenha-o. O Desktop 0.3.0 funciona separadamente.
3. Para migrar do Core experimental, salve os PDFs e feche as janelas do Magnum Sign. Confira a procedência e o [SHA-256](https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/SHA256SUMS.txt). O MSI ainda não tem assinatura de código. Execute-o com seu usuário do Windows. A troca desativa a conexão da extensão experimental, inclusive quando o Core antigo também aparece como 0.2.0.
4. Reabra a extensão e clique em **Atualizar** ou **Atualizar certificados**. Confira **Conectado**. A lista pode ficar sem seleção quando mais de um certificado está disponível. Escolha o titular correto.

### Como resolver problemas de conexão

- **Acesso ao Core bloqueado**. Abra **Corrigir conexão** e confira o ID e o pacote acima. Se a edição estiver correta, consulte o administrador sobre as políticas de Native Messaging. O botão de atualização sozinho não troca o Core.
- **Core não encontrado ou incompatível**. Instale ou repare o MSI indicado. Em Configurações, abra **Sobre o Magnum Sign** para consultar as versões.
- **Conectado e lista vazia**. Confira os certificados pessoais do Windows e, para um token, a conexão e o driver. Atualize a lista. O Core só abre o canal durante as operações. A detecção pode repetir uma consulta interrompida uma vez.
- **Resultado de assinatura incerto**. Verifique o documento e a operação antes de tentar outra assinatura. A extensão não reenvia uma assinatura automaticamente.

## Carregamento manual para desenvolvimento

1. Na pasta de distribuição, execute MagnumSign-Core-x64.msi. A instalação é individual e inclui o runtime .NET. Verifique a origem e o SHA-256 do pacote. Esta compilação de avaliação ainda não tem assinatura de código.
2. No Chrome 140 ou posterior, abra chrome://extensions e ative o modo do desenvolvedor para este ensaio. Clique em Carregar sem compactação e escolha a pasta extensao que contém manifest.json. Mantenha-a no mesmo local. Fixe o ícone à barra de ferramentas.
3. Abra o Magnum Sign. Se aparecer Componente de assinatura não encontrado, verifique a instalação, o ID e as políticas corporativas do Chrome. Atualize a conexão com Verificar novamente. O botão Instalar componente abre as instruções e o link da versão no GitHub. Confira se o pacote é da mesma edição da extensão.
4. Em caso de reparo, atualização ou remoção, feche as janelas do produto. Na pasta extraída, abra o PowerShell e execute `.\core.ps1 -Acao Reparar` ou `.\core.ps1 -Acao Remover`. O Windows também oferece remoção em Aplicativos instalados. Não altere a política de execução para rodar os scripts. Use o MSI e as opções do Windows se sua organização bloquear scripts.
5. Ao atualizar, mantenha uma cópia da versão anterior. Use o MSI compatível com a edição e o ID da extensão. Para excluir também as preferências e o histórico, remova a extensão no Chrome.

## Apoio opcional

Na tela inicial, no resultado ou em Configurações → Sobre o Magnum Sign, escolha **Apoiar o projeto**. A doação é anônima para o público. Somente ao escolher **Doar pela Stripe** você abre a página da Lumen Axis. O pagamento pode identificar você perante a Stripe e a Lumen Axis. Nenhum recurso depende de doação. Para suporte, acesse https://github.com/lucianumm/magnum-sign/issues sem anexar documentos ou dados pessoais.

## Assinar um PDF

1. Conecte o token se necessário. Confira o titular, emissor e validade. O programa não pede um arquivo PFX nem guarda PIN. Se o certificado não aparecer, verifique a instalação do middleware do fabricante e use Atualizar. A associação de uma chave ao certificado não garante a presença física do token.
2. Selecione ou arraste o documento de até 32 MiB e 1.000 páginas. Na extensão, **Usar PDF da aba atual** tenta ler novamente um endereço HTTPS direto terminado em .pdf. Confira o conteúdo recebido. Em caso de bloqueio, download autenticado, endereço local ou redirecionamento, use o arquivo salvo no computador.
3. Navegue pelo PDF. A lupa procura texto existente, sem OCR. O ícone de arquivo com lupa confere as assinaturas já presentes. Em Configurações, escolha aparência, dimensões, posição inicial, dados visíveis, motivo e local. Os padrões de dimensão se aplicam ao inserir o selo. Para um selo existente, use os campos no editor.
4. Use Adicionar assinatura. Mova com o mouse ou setas e ajuste pelos cantos. Os botões permitem escolher a página final, o alinhamento rápido e o bloqueio de proporção. O desenho no editor é uma prévia. Dados confirmados, tipografia e hora local são inseridos pelo Core no PDF.
5. Clique em **Revisar e assinar**. Compare arquivo, posição, certificado, perfil e resumo SHA-256. Confirme no Windows somente se concordar. O próprio provedor solicita o PIN se necessário.
6. Aguarde a verificação. Confira a integridade, a cadeia, a revogação, o perfil e os carimbos em Ver detalhes. Salvar PDF assinado cria uma cópia com sufixo _assinado. Confira a pasta ou o destino escolhido. Abrir documento mostra o resultado no leitor local.
7. Validar no ITI abre https://validar.iti.gov.br/ sem enviar o arquivo. Se decidir fazer a verificação externa, leia os termos do serviço e escolha o PDF por conta própria.

## Acrescentar uma assinatura

Abra o PDF já assinado e escolha **Adicionar assinatura**. O Core confere as assinaturas existentes na revisão. Se a página tiver selos visíveis, o menu **Posição** oferece **Sobre o selo 1**, **Sobre o selo 2** e assim por diante. A numeração segue a ordem dos campos na página. Se a assinatura for invisível, escolha a posição livremente.

Quando um selo se sobrepõe a outro, o novo fica sem fundo branco. Arraste o selo ou use as setas se os nomes ficarem sobrepostos. Cada assinatura tem seu próprio campo e fica em uma revisão separada do arquivo.

Depois de assinar, escolha **Salvar e adicionar outra assinatura** ou, se já tiver salvado, **Adicionar outra assinatura**. Confira o certificado de quem assinará a próxima revisão, posicione o selo e autorize a nova operação. O atalho aceita cópias de até 32 MiB com menos de 32 assinaturas.

O Magnum Sign reconhece também assinaturas antigas do Adobe com SHA-1. O aviso na revisão informa que os bytes conferem. A confiança na cadeia e a revogação são avaliadas separadamente. As novas assinaturas usam SHA-256. A extensão interrompe a operação se não conseguir conferir uma assinatura, se houver alterações após a última assinatura ou se encontrar restrições à inclusão de campos.

## Confiança e data

A hora declarada vem do computador. Para solicitar uma referência temporal RFC 3161, configure o endereço público HTTPS de uma autoridade de confiança, sem credenciais na URL. A configuração usa PAdES ETSI com carimbo e não afirma conformidade AD-RT. Se o serviço falhar, verifique o endereço e a rede. Para uma nova assinatura sem carimbo, apague o endereço, revise novamente e confirme expressamente, se o procedimento permitir.

Para certificados identificados como ICP-Brasil, o perfil básico AD-RB exige revogação verificada. Se o Windows não tiver dados locais suficientes, o Core tenta a consulta online automaticamente. O perfil ETSI sem referência explícita permite revogação desconhecida com aviso. Não use essa opção se o destinatário exigir a política ICP-Brasil. Nenhum perfil libera a criação de uma assinatura com certificado revogado, expirado ou de cadeia não confiável.

## Recuperação e privacidade

Na extensão, a cópia de recuperação dura 30 minutos a partir da última gravação ou até terminar a sessão do Chrome. Ao passar para a janela flutuante ou preparar uma assinatura, o editor pode renovar a cópia se restarem menos de cinco minutos. No Desktop, fechar a janela encerra a sessão. Clique em Fechar PDF ou limpe a sessão em Configurações. Se a conexão cair durante a assinatura, confira o resultado antes de iniciar outra operação. Uma operação incerta nunca é repetida automaticamente. Em caso de cancelamento do PIN, use a janela do próprio provedor.

A máscara do selo não apaga informações do certificado público. O histórico opcional fica desativado por padrão. Use Configurações para excluir uma entrada ou limpar a lista.
