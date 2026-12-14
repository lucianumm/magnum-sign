# Instalador local do Magnum Sign 0.2.0

O executável Instalar-Magnum-Sign-0.2.0.exe é um assistente para o Windows x64 com .NET Framework 4.8. Ele incorpora o MSI do Core e o ZIP da extensão de desenvolvimento. Não requer Node, PowerShell ou o SDK na máquina de uso. Esta compilação de avaliação não possui assinatura de código.

1. Feche o editor do Magnum Sign. Execute o assistente e selecione **Atualizar** se o Core já estiver instalado. Em um computador novo, escolha **Instalar**.
2. Selecione **Abrir Chrome e copiar pasta**. Se necessário, digite `chrome://extensions` na barra de endereço do Google Chrome.
3. Ative **Modo do desenvolvedor**. Clique em **Carregar sem compactação**, pressione Ctrl+L na janela de seleção, cole com Ctrl+V e pressione Enter. Confirme com **Selecionar pasta**.
4. Confirme a versão 0.2.0 no Chrome e confira se aparece **Conectado**. O caminho permanente do assistente é `%LOCALAPPDATA%\Magnum Sign\0.2.0\extensao`. Mantenha essa pasta enquanto a extensão estiver em uso.

O instalador verifica hashes do MSI, do ZIP e dos arquivos instalados. Caso encontre conteúdo diferente, interrompe a preparação. O assistente não configura políticas administrativas, não edita perfis do navegador e não solicita PIN ou acesso às chaves privadas. Fechar a janela do assistente não desinstala os componentes.

Para remover a extensão, use a opção Remover na tela de extensões do Chrome. Se nenhum outro perfil usar a pasta, pode-se remover a cópia da extensão. A manutenção do Core fica em Aplicativos instalados do Windows. O Core é independente do navegador e pode atender outros perfis.

## Recompilar

Na raiz do projeto, execute `./scripts/build-local-setup.ps1 -Release artifacts/release-0.2.0` em PowerShell 7.3 ou posterior, após compilar e inspecionar o pacote. O script incorpora as cargas da versão indicada e fixa seus hashes no executável gerado.

[Instruções oficiais do Chrome para extensões locais](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
