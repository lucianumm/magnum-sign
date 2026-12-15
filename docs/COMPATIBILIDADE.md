# Relatório de compatibilidade e limites

**Extensão 0.2.1, Core 0.2.0 da loja e Desktop 0.3.0 · 15 de dezembro de 2026**

A migração local do Core manual 0.1.3 para o Core 0.2.0 da loja foi testada no Windows x64. No Chrome for Testing, com a chave pública da loja e o registro nativo real, a extensão 0.2.1 listou os certificados ao iniciar, atualizar e recarregar. O teste conferiu duas revisões de um PDF gerado para ensaio. A extensão 0.2.0 também se conectou ao Core da loja. O ensaio não utilizou uma chave pessoal nem incluiu a publicação da atualização pelo painel.

O Desktop inclui o Core e apresenta o editor pelo WebView2 140 ou posterior. O Core separado para o Chrome aceita a origem da loja. Os ensaios históricos abaixo dizem respeito às versões indicadas. Ainda falta confirmar o fluxo completo do Desktop com credenciais de laboratório A1 e A3 e a instalação pela loja.

Na compilação local do Desktop 0.3.0, a janela indicou conexão com o Core 0.2.0, enumerou certificados e exibiu um PDF de demonstração com duas assinaturas. O relatório indicou integridade confirmada nas duas revisões e cobertura total na segunda. A cadeia local dos certificados de ensaio não era confiável. A conferência não usou chaves pessoais. A inspeção dos MSIs comparou 286 arquivos do Desktop e 253 do Core para Chrome com a saída de compilação.

Na versão 0.1.3, o Core reconheceu uma assinatura invisível no formato `adbe.pkcs7.sha1` e confirmou a cobertura da revisão inteira. Em outro arquivo, com duas assinaturas, identificou as duas revisões e avisou que a posição escolhida se sobrepunha a um selo. As leituras foram locais, sem assinar documentos. Foi observado um resultado de assinatura qualificada aprovada no VALIDAR com certificado A1 na 0.1.3. Isso é evidência específica daquela assinatura e não comprova todos os perfis de assinatura nem a homologação do programa. O perfil AD-RB continua exigindo revogação confirmada para quem vai assinar.

O pacote produz assinaturas criptográficas reais. A evidência disponível permite verificar a integridade das amostras e o funcionamento da comunicação local. A aceitação de uma assinatura ICP-Brasil por um destinatário específico ainda depende dos ensaios com credenciais, leitores e políticas reais.

A versão 0.2.0 usa o mesmo processo criptográfico, com nova apresentação visual. O relatório local do Core não se apresenta como resultado emitido pelo ITI.

## Ambiente e evidências da versão 0.1.1

| Componente | Ensaio | Resultado observado |
|---|---|---|
| Windows x64, build 26300 | Instalação por usuário com WiX, atualização de 0.1.0 para 0.1.1, reparo e remoção | Manifesto, registro HKCU e versão conferidos. Ao final, pasta, registro do Chrome e entrada de desinstalação ausentes |
| Pacote MSI | ICE e extração do gabinete com WiX 5.0.2 | Todos os arquivos conferidos por SHA-256. Os avisos [ICE91](https://learn.microsoft.com/en-us/windows/win32/msi/ice91) correspondem ao destino deliberadamente individual. A contagem e o hash do pacote estão em inspecao.json |
| Chrome for Testing 160.0.8195.19, perfil temporário | Extensão MV3 carregada sem compactação e host instalado | Conexão real por Native Messaging, enumeração e verificação de um PDF com duas assinaturas. Integridade das duas revisões e cobertura final confirmadas |
| Certificados do Windows | Consulta offline a CurrentUser/My e LocalMachine/My | Cinco entradas distintas na consulta inicial. Sem uso de chaves pessoais, sem alteração dos repositórios. A contagem não indica elegibilidade |
| .NET 10.0.16 x64 | 48 testes de certificados, 29 de protocolo e 18 do motor PDF | As 95 verificações incluem situações controladas de validade, finalidade, provedor, revogação, PIN, falsos consentimentos, conteúdo adulterado, cadeia e revisão incremental |
| Extensão | 33 testes Vitest e cenários de navegador | Transformações com rotação, zoom, DPR, UserUnit e recortes, limites de arquivo, estados de sessão, bloqueio de repetição e preservação da revisão anterior |
| Fluxo completo com transcrição | Respostas geradas pelo motor .NET com credencial ECDSA efêmera, consentimento de teste e transporte reproduzido no perfil isolado | Revisão em janela flutuante, recusa, cancelamento, aprovação, reabertura, download com SHA-256 idêntico e detecção de desconexão e de byte alterado. Cenário separado do ensaio com o MSI |
| Verificação externa | pyHanko 0.38.2, seis PDFs ETSI e sete assinaturas | RSA, ECDSA em quatro rotações e duas assinaturas incrementais. Primeira revisão íntegra com alteração posterior classificada como preenchimento de formulário. Cobertura integral na última revisão |

Os certificados de teste são âncoras artificiais apenas para o processo de validação do ensaio. O Windows não recebeu raízes de teste. Os relatórios do visualizador exibem separadamente integridade, cobertura da revisão, confiança atual, revogação, atributo de política e referência de tempo. A data declarada é a do computador.

## Escopo da versão

- Plataforma alvo Windows 10 e 11 x64. A execução ocorreu no build acima. Falta uma matriz independente das edições e versões suportadas. Chrome 140 é o mínimo declarado, sem ensaio de todas as versões intermediárias. Edge, macOS e Linux não foram implementados.
- Entrada de até 32 MiB, 1.000 páginas e no máximo 32 assinaturas no total. Permissões condicionais, XFA, criptografia, estruturas inconsistentes, formatos de assinatura não reconhecidos e alterações após a última assinatura podem impedir nova assinatura. Riscos de documentos complexos exigem revisão técnica contínua.
- RSA a partir de 2.048 bits e ECDSA a partir de 256 bits com SHA-256, via provedores do Windows. É necessário que o middleware disponibilize a chave ao sistema. Não há suporte direto a dispositivos exclusivos de PKCS#11, PIN digitado no produto, serviços remotos proprietários ou armazenamento de segredos.
- O modo básico com política AD-RB 1.3 usa o artefato DER incorporado e requer vínculo ICP e revogação verificada. A leitura PBAD pode depender de suporte adicional no leitor. A classificação local não faz uma validação completa da política, da confiança histórica ou da assinatura da lista oficial de políticas.
- O carimbo opcional usa o modo ETSI e RFC 3161. O serviço precisa oferecer HTTPS público e atender às validações do cliente. Não há credenciais de serviço incorporadas. Não há AD-RT, AD-RV, AD-RC, AD-RA ou LTV implementados.
- A cópia de sessão é temporária e é restrita ao perfil local. Encerrar a janela durante a chamada ao provedor pode deixar resultado desconhecido. Não há repetição automática.
- Os instaladores e executáveis do projeto ainda não têm Authenticode. O envio da extensão à loja não representa homologação pelo ITI.

## Antes do uso em produção

1. Executar ensaios com certificado A1 e com cada token e cartão A3 de laboratório. Registrar versões do KSP ou CSP, middleware, Windows, Chrome e firmware. Não registrar PIN, CPF, documentos ou chaves. Testar desconexão e cancelamento sem provocar bloqueio de credenciais reais.
2. Testar caminhos de confiança ICP, renovação, certificado expirado, revogado e revogação indisponível com evidências reais controladas. Confirmar a lista assinada de políticas do [ITI](https://www.gov.br/iti/pt-br/assuntos/repositorio/lista-de-politicas-de-assinatura), o [estado de AD-RB](https://www.gov.br/iti/pt-br/assuntos/repositorio/assinatura-digital-com-referencia-basica-ad-rb) e a validade das raízes em cada lançamento.
3. Testar TSA real autorizada. Conferir nonce, vínculo do resumo, resposta, cadeia, revogação e confiança na hora. Falhar com segurança diante de interrupção e repetir apenas após nova revisão.
4. Com PDF de ensaio autorizado, verificar cada perfil no Acrobat Reader e no [VALIDAR](https://validar.iti.gov.br/). Registrar relatório de cada assinatura, integridade, alterações após assinatura, confiança, revogação, política e hora. Não enviar arquivo do usuário automaticamente.
5. Concluir avaliação independente de segurança e privacidade. Tratar dependências, atualização autenticada, publicação do código correspondente, ID de produção e assinatura de código. Veja [Licenças](LICENCAS.md) e [Privacidade](PRIVACIDADE.md).

## Referências de enquadramento

A avaliação jurídica precisa considerar o contexto de cada operação. A [MP 2.200-2/2001, art. 10](https://www.planalto.gov.br/ccivil_03/mpv/antigas_2001/2200-2.htm) trata dos documentos eletrônicos. A [Lei 14.063/2020, art. 4º, III](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm) define a assinatura eletrônica qualificada. A [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm) orienta a análise do tratamento de dados. O produto não determina automaticamente os efeitos jurídicos de um documento. Veja também a matriz de implementação no [motor PDF](PADES.md) e as regras dos [certificados](CERTIFICADOS.md).
