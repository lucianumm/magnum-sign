# Ficha da Chrome Web Store

## Identificação

- **Nome** · Magnum Sign | Assinador Digital
- **Desenvolvedor** · Lumen Axis
- **Idioma** · Português (Brasil)
- **Categoria sugerida** · Produtividade, ferramentas
- **Distribuição proposta** · Pública e gratuita, com foco no Brasil
- **Página inicial** · https://github.com/lucianumm/magnum-sign
- **Suporte** · https://github.com/lucianumm/magnum-sign/issues
- **Privacidade** · https://github.com/lucianumm/magnum-sign/blob/main/docs/PRIVACIDADE.md

## Descrição para a loja

Assine documentos PDF no Chrome com seu certificado digital do Windows. Para assinar, instale também o Magnum Sign Core da Lumen Axis para Windows x64. O link para o componente está na extensão.

Abra um PDF do computador, arraste o arquivo para o Magnum Sign ou use um PDF disponível na aba atual. Selecione o certificado, posicione o selo e veja uma prévia. Confira os dados, autorize a assinatura no Windows e salve a cópia assinada.

• Posicione e redimensione o selo com o mouse ou o teclado.
• Personalize a aparência, os dados visíveis e o tema claro ou escuro.
• Confira a integridade das revisões e acrescente outras assinaturas quando o documento permitir.
• Use o atalho para validar o arquivo no portal do ITI. Você decide se deseja enviá-lo.

O processamento do PDF ocorre no computador. A consulta automática de certificados pode contatar as autoridades certificadoras. Com o carimbo de tempo opcional, o serviço escolhido recebe um resumo criptográfico. A extensão não pede sua chave privada ou PIN. O próprio provedor do certificado pode solicitar autenticação.

Requer Google Chrome 140 ou posterior, Windows x64 e o Magnum Sign Core 0.2.0 para a Chrome Web Store. Aceita PDFs de até 32 MB. Para assinar, use um certificado compatível com as interfaces do Windows. Tokens e cartões podem exigir os drivers do fabricante. Arquivos protegidos ou com restrições de alteração podem impedir a assinatura.

O Magnum Sign é gratuito e de código aberto. A contribuição voluntária pela Stripe não desbloqueia recursos e é anônima para o público. A Stripe e a Lumen Axis podem identificar o doador. Não há vínculo institucional com o ITI. As telas usam dados fictícios.

## Finalidade única

Permitir que o usuário prepare, assine e confira documentos PDF localmente com certificados do Windows. A visualização, a leitura de assinaturas, a seleção de credenciais e a gravação da cópia fazem parte da mesma operação.

## Justificativas para permissões

| Permissão | Justificativa |
| --- | --- |
| nativeMessaging | Comunica-se exclusivamente com com.magnum.sign para selecionar certificados e conferir ou assinar o PDF com autorização local. |
| activeTab | Após o clique em Usar PDF da aba atual, obtém o endereço da aba ativa para ler aquele PDF HTTPS. Não acompanha outras abas nem o histórico. |
| storage | Salva preferências, estado temporário de recuperação e histórico local se ativado. |
| alarms | Expira a cópia cifrada usada para recuperação da sessão. |
| downloads | Grava a cópia assinada por solicitação do usuário e confere o resultado desse download. |

Não há código remoto executado pela extensão. JavaScript, PDF.js, WebAssembly, ícones, worker e fontes acompanham o pacote. O PDF HTTPS é lido como documento. O Core nativo é instalado separadamente. A extensão não usa scripts de conteúdo nem permissões permanentes de sites.

## Tratamento de dados para revisão

A extensão manipula nomes e metadados de certificados, nome e conteúdo do PDF e, sob comando do usuário, a URL de um PDF aberto. Esses dados são usados no dispositivo para o fluxo de assinatura. A Lumen Axis não tem um servidor que receba o conteúdo, histórico ou certificados. A recuperação temporária usa IndexedDB cifrado e uma chave de sessão. O histórico é opcional e local. Os mecanismos de revogação podem consultar a AC. O serviço opcional de tempo recebe um resumo. A página de doação e o portal VALIDAR são externos. As declarações da ficha devem refletir os campos e definições vigentes no painel e a política publicada.

## Instruções de teste para o revisor

Em Windows x64, instale o Core 0.2.0 da loja disponível em https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Core-Chrome-0.2.0-x64.msi . Confira a versão e a origem. Não há login do Magnum Sign. Abra a extensão, confirme a conexão e selecione um PDF de teste. Confira zoom, posição do selo e configurações. Para testar uma assinatura, use apenas um certificado de laboratório autorizado disponível no Windows. Revise, confirme no Windows, salve e verifique a cópia. É possível conferir e visualizar PDFs sem usar uma chave privada. Não envie credenciais nem documentos de terceiros.

## Material gráfico

As pastas de publicação incluem um ícone de 128 × 128, três capturas de 1280 × 800 e imagens promocionais sem texto de 440 × 280 e 1400 × 560. Todas as identidades e o documento de demonstração são fictícios.
