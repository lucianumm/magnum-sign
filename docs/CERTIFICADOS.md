# Certificados no Windows

**Magnum Sign Core · Windows x64 · revisão de 13/12/2026**

O Core consulta os repositórios pessoais do usuário e da máquina em modo de leitura. A assinatura exige que o Windows ou o middleware do fabricante disponibilize uma chave associada ao certificado selecionado. O instalador do Core não instala certificados raiz, drivers, tokens ou credenciais.

## Como selecionar uma identidade

1. Conecte o dispositivo, se necessário. Instale apenas o middleware oficial do fabricante e confira se o certificado aparece em `certmgr.msc` para o usuário ou `certlm.msc` para a máquina.
2. Abra o Magnum Sign e atualize a lista. Confira titular, emissor, período de validade, série e situação da cadeia. Um certificado presente no repositório pode ter uma associação de chave desatualizada.
3. Ao preparar uma assinatura, o Core tenta automaticamente completar a cadeia e consultar a revogação pela internet quando o cache local não basta. A opção de consulta online nas configurações faz a verificação online desde o início. Uma rede corporativa, a falta de uma AC intermediária ou uma LCR/OCSP indisponível ainda podem impedir a confirmação.
4. Confirme arquivo, página, posição, certificado e demais parâmetros na extensão e na janela nativa. Para um A3, use exclusivamente a interface do provedor criptográfico. O Core não solicita, transmite nem armazena o PIN.
5. Em caso de PIN recusado, interrompa as tentativas e consulte as orientações do emissor. Um PIN bloqueado depende do procedimento do fabricante. Se o dispositivo for removido, reconecte-o e atualize a lista antes de iniciar outra operação.

## Descoberta e uso da chave

O serviço em `apps/native-host/MagnumSign.Certificates` abre `CurrentUser/My` e `LocalMachine/My` com `ReadOnly | OpenExistingOnly`. Se um repositório estiver inacessível, consulta o outro. Se nenhum abrir, devolve um erro. Duplicatas são resolvidas pelo SHA-256 do DER com preferência pela entrada com associação à chave. O campo `thumbprint` convencional do Windows serve para apresentação e comparação de relatórios. A seleção e a autorização usam o identificador SHA-256 de 64 caracteres hexadecimais.

A listagem consulta metadados com [CertGetCertificateContextProperty](https://learn.microsoft.com/en-us/windows/win32/api/wincrypt/nf-wincrypt-certgetcertificatecontextproperty) e lê o nome e o tipo do provedor em [CRYPT_KEY_PROV_INFO](https://learn.microsoft.com/en-us/windows/win32/api/wincrypt/ns-wincrypt-crypt_key_prov_info). Quando há informação suficiente, o serviço verifica se o KSP ou CSP está registrado. Nos provedores Microsoft de cartão inteligente, [SCardGetStatusChange](https://learn.microsoft.com/en-us/windows/win32/api/winscard/nf-winscard-scardgetstatuschangew) consulta a disponibilidade de leitores sem abrir uma sessão com o cartão. A ausência de leitor ou de cartão pode ser identificada. Uma resposta de presença não identifica qual token está inserido.

A listagem evita abrir a chave privada e não realiza uma assinatura de teste. `hasKey` indica associação registrada. A disponibilidade efetiva depende do dispositivo, da permissão de acesso à chave e das capacidades do provedor no momento da operação. Após confirmação, o host reabre o certificado pelo identificador, verifica novamente as condições e o motor PDF pede ao provedor a assinatura dos atributos CMS. O Core não oferece exportação de chave privada e não exige arquivos PFX ou P12.

Os [códigos de retorno de cartão inteligente](https://learn.microsoft.com/en-us/windows/win32/secauthn/authentication-return-values) e erros de criptografia são traduzidos para mensagens de cancelamento, PIN incorreto ou bloqueado, dispositivo removido, acesso negado, falha ou incompatibilidade do provedor. Drivers que retornam apenas uma falha genérica podem limitar a precisão do diagnóstico.

## OIDs e proteção dos dados

A revisão usou o [índice de normas vigentes do ITI](https://www.gov.br/iti/pt-br/assuntos/legislacao/documentos-principais/documentos-principais), o [DOC-ICP-04](https://repositorio.iti.gov.br/resolucoes/Resolucao179_DOC-ICP-04.htm) e o [DOC-ICP-04.01](https://repositorio.iti.gov.br/instrucoes-normativas/IN2020_15_DOC-ICP-04.01.htm). Reconfira a vigência antes de cada distribuição.

| Campo | Uso |
| --- | --- |
| Políticas de certificado, `2.5.29.32` | As famílias `2.16.76.1.2.1.n` a `2.16.76.1.2.4.n` identificam A1 a A4. A leitura de certificados de perfis anteriores atende ao acervo ainda em uso. A política informada não comprova a presença física de um token. |
| Nome do titular, `2.5.4.3` | Exibe o nome declarado no certificado. O sufixo numérico típico do Common Name é removido. O aplicativo não deduz CPF ou CNPJ do nome. |
| Número no DN, `2.5.4.5` | Quando houver metadados brasileiros, interpreta CPF ou CNPJ conforme o comprimento e os dígitos verificadores. É distinto do número de série X.509. |
| SAN, `2.5.29.17`, otherName `2.16.76.1.3.1` | Lê o CPF nas onze posições seguintes às oito posições da data de nascimento. Descarta os outros dados do campo. |
| otherName `2.16.76.1.3.3` e `2.16.76.1.3.2` | Lê o CNPJ e o nome do responsável quando disponíveis. O CPF do responsável não substitui o CNPJ do titular. |
| Unidade organizacional, `2.5.4.11` | Mostra o rótulo e-CPF ou e-CNPJ quando o respectivo termo aparece na unidade e há documento e política compatíveis. |

O serviço valida os dígitos de controle de CPF e CNPJ, inclusive o [CNPJ alfanumérico](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj). Identificadores ausentes, inválidos ou conflitantes são omitidos. O campo de documento da extensão já chega mascarado. Os DNs exibidos recebem uma filtragem de identificadores em formatos usuais. Recomenda-se tratar todo o conteúdo como dado pessoal, pois os campos livres podem incluir outras informações.

**Atenção ao compartilhar o PDF.** Ocultar um número no selo afeta a representação gráfica. O certificado X.509 público incorporado ao CMS conserva seus dados originais, inclusive os identificadores nele declarados. Um destinatário pode examiná-los com um validador.

## Critérios de validação

O Core usa [X509ChainPolicy](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509chainpolicy?view=net-10.0) com a confiança do Windows, sem ignorar erros de política. A listagem e a leitura de assinaturas anteriores usam o cache local, sem downloads de certificados solicitados pelo Core. Ao preparar uma assinatura, se a primeira leitura local indicar cadeia não confiável ou revogação indeterminada em um certificado ainda válido, o Core repete a validação online automaticamente. O Windows pode recuperar intermediárias e evidências de revogação pelos serviços disponíveis. A configuração limita a cinco segundos cada recuperação de URL. A consulta da cadeia inteira pode levar mais tempo. Esses serviços não recebem o PDF.

- A chave precisa ser RSA de pelo menos 2.048 bits ou ECDSA de pelo menos 256 bits. A finalidade da chave e os usos estendidos são examinados. Certificados de AC, carimbo do tempo e usos incompatíveis ficam impedidos. O suporte é um subconjunto do [DOC-ICP-01.01](https://repositorio.iti.gov.br/instrucoes-normativas/IN2026_39_DOC-ICP-01.01.htm).
- A validade é avaliada no instante da consulta. Há aviso nos últimos 30 dias quando as demais verificações são positivas. Certificados expirados ou ainda sem validade ficam bloqueados.
- A indicação de confiança informa a construção da cadeia e seus erros estruturais e de validade. A revogação recebe um campo separado, com consulta dos certificados finais e intermediários, excluindo a raiz. Uma revogação conhecida bloqueia a assinatura.
- Quando faltam evidências de revogação, o Core tenta uma consulta online durante a preparação da assinatura. Se ela também não confirmar a revogação, o perfil AD-RB para uma identidade ICP-Brasil é bloqueado; a aplicação não troca de perfil automaticamente. O perfil ETSI básico pode ser escolhido mediante revisão e confirmação da advertência.
- `AssessOffline` pode usar certificados públicos encontrados no PDF como elementos auxiliares. Eles não se tornam âncoras de confiança. A leitura representa uma avaliação local presente, sem reconstrução do estado histórico de revogação.
- A indicação ICP-Brasil exige política de assinatura identificada, cadeia confiável no Windows e correspondência do SHA-256 da raiz com os certificados v5 ou v12 do [repositório oficial da AC-Raiz](https://www.gov.br/iti/pt-br/assuntos/repositorio/repositorio-ac-raiz). As referências de raiz seguem o capítulo 11 do [DOC-ICP-15.03, IN 44/2026](https://repositorio.iti.gov.br/instrucoes-normativas/IN2026_44_DOC-ICP-15.03.htm). Também devem ser avaliados o [DOC-ICP-15](https://repositorio.iti.gov.br/resolucoes/Resolucao182_DOC-ICP-15.htm), o [DOC-ICP-15.01](https://repositorio.iti.gov.br/instrucoes-normativas/IN2021_01_DOC-ICP-15.01.htm) e o [DOC-ICP-15.02](https://repositorio.iti.gov.br/instrucoes-normativas/IN2026_43_DOC-ICP-15.02.htm). A indicação de origem do certificado não estabelece por si só conformidade da assinatura.

| Raiz oficial | SHA-256 do DER consultado |
| --- | --- |
| [v5](https://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv5.crt) | `CAA53FC6091C6951887C976E378F6EF89AA6377C55D97B6475422B71ED7E9B17` |
| [v12](https://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv12.crt) | `D8478E37CE19C690CF657381E68FE600E4E1A042536830F06847E03E554C4B01` |

A atualização dessas referências exige conferir os certificados oficiais, a política vigente e a implementação em `CertificateRules.cs`. Não instale uma raiz recebida por e-mail para resolver uma falha de confiança.

## Testes e limites

Execute no Windows x64 com o SDK .NET 10, na raiz do repositório.

```powershell
dotnet test apps/native-host/MagnumSign.Certificates.Tests -c Release
dotnet test apps/native-host/MagnumSign.Protocol.Tests -c Release
```

A categoria `WindowsReadOnly` consulta os repositórios e os registros dos provedores do sistema. A saída limita-se a contagens. Os testes de regras empregam chaves efêmeras, metadados construídos para teste e códigos de erro controlados. A integração do protocolo injeta consentimento e elegibilidade de teste em memória e assina o PDF de fato. Esses certificados ficam fora dos repositórios.

A validação em equipamento físico continua pendente para cada fabricante, modelo, versão de middleware e edição do Windows. Devem ser exercitados A1 ICP-Brasil, A3 USB e leitor de cartão, prestador remoto exposto pelo Windows, retirada do token, cancelamento de PIN, cadeia incompleta, LCR vencida, revogação conhecida e falhas de rede. Use credenciais e dispositivos de laboratório para os cenários de falha. Verifique manualmente o PDF de teste em validadores independentes e no VALIDAR, com autorização do titular.

O código usa CNG e CryptoAPI pelos provedores disponíveis no Windows. Não existe módulo PKCS#11 direto nesta versão. Um dispositivo que oferece exclusivamente uma biblioteca PKCS#11 exige integração própria, seleção autenticada do módulo e validação do mecanismo de autenticação do fabricante. Não foram testados modelos específicos de tokens ou cartões, nem foi demonstrada homologação do produto.
