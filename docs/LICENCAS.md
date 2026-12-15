# Licenças do Magnum Sign

A Lumen Axis distribui o código original do Magnum Sign sob a GNU Affero General Public License, versão 3 (AGPL-3.0-only), sem garantia. O [código da extensão 0.2.1](https://github.com/lucianumm/magnum-sign/tree/main/apps/extension) inclui as instruções de compilação no README do projeto. O [código da edição Desktop 0.3.0 e do Core 0.2.0 da loja](https://github.com/lucianumm/magnum-sign/tree/v0.3.0) inclui os scripts de compilação e as instruções. A edição experimental anterior para o Chrome permanece em v0.2.0. A licença completa acompanha o produto. As licenças de componentes independentes continuam vigentes.

O Desktop utiliza Windows Forms e o SDK Microsoft.Web.WebView2. O instalador inclui os avisos e termos de redistribuição dos componentes. O Microsoft Edge WebView2 Runtime é um componente separado do Windows, sujeito aos termos do fornecedor.

O Core usa iText .NET Community e seu adaptador Bouncy Castle, ambos na versão 9.8.1.1. Preserve os avisos de licença, copyright e a informação de produtor do iText no PDF. Ao modificar e distribuir o software, ofereça o código-fonte correspondente nos termos da AGPLv3.

Referências do fornecedor

- https://itextpdf.com/how-buy/AGPLv3-license
- https://www.gnu.org/licenses/agpl-3.0.html

Dependências distribuídas incluem .NET e System.Security.Cryptography.Pkcs sob MIT com avisos de terceiros, BouncyCastle.Cryptography sob licença permissiva do projeto, React, React DOM, Zustand e Zod sob MIT, Lucide sob ISC com avisos MIT aplicáveis, PDF.js sob Apache-2.0 com licenças próprias para fontes, mapas e codecs, Tailwind CSS sob MIT e Inter sob SIL OFL 1.1. Vite, TypeScript, Vitest, Playwright, WiX e o renderizador de ícones são ferramentas de desenvolvimento. Consulte package-lock.json, packages.lock.json, o inventário e o diretório de avisos da distribuição para versões e textos. Reavalie dependências transitivas e eventuais requisitos de marca e redistribuição a cada lançamento.
