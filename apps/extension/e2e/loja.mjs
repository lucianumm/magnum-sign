// Capturas reais em um perfil de teste, com pessoa e documento fictícios.
// Este script fica fora da pasta da extensão e não solicita nenhuma assinatura.
import core from '../core.json' with { type: 'json' }
import { chromium, expect } from '@playwright/test'
import { readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const dist = resolve(process.env.MAGNUM_FLOW_DIST || 'dist')
const out = resolve(process.env.MAGNUM_STORE_ART || '../../artifacts/loja')
mkdirSync(out, { recursive: true })
const fixture = JSON.parse(readFileSync(process.env.MAGNUM_FLOW_FIXTURE,'utf8').replace(/^\uFEFF/,''))
const manifest = JSON.parse(readFileSync(join(dist,'manifest.json')))
assert.equal(fixture.kind,'magnum-test-only-v1')
assert.equal(fixture.version.version,core.version)
const id = createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex')
  .slice(0,32).replace(/./g,c => String.fromCharCode(97 + parseInt(c,16)))
const url = 'chrome-extension://' + id + '/index.html'

function demo() {
  // Documento de demonstração, sem qualquer dado de um usuário do produto.
  const blue='.068 .147 .263', mid='.27 .34 .44', gold='.65 .45 .14'
  const label=(x,y,size,text,font='R',color=mid) =>
    'BT '+color+' rg /'+font+' '+size+' Tf '+x+' '+y+' Td ('+text+') Tj ET\n'
  const body=[
    blue+' rg 0 406 720 12 re f\n',
    gold+' rg 48 345 3 32 re f\n',
    label(62,365,10,'ESTÚDIO   /   AURORA','B',blue),
    label(62,348,10,'Design e arquitetura'),
    label(521,360,9,'DOCUMENTO DE DEMONSTRAÇÃO','B',gold),
    label(48,286,29,'Termo de entrega','B',blue),
    label(48,264,12,'Projeto Horizonte    /    Etapa 02'),
    '.83 .86 .9 RG .65 w 48 239 m 672 239 l S\n',
    label(48,208,12,'Declaramos que os arquivos finais do projeto foram entregues para revisão. O material inclui as'),
    label(48,188,12,'plantas de referência, o memorial descritivo e o cronograma atualizado de execução.'),
    label(48,152,12,'A assinatura registra a ciência do recebimento e a conclusão desta etapa.'),
    label(48,76,9,'RESPONSÁVEL PELA ENTREGA','B',gold),
    label(48,52,16,'Marina Almeida','B',blue),
    label(48,32,11,'Coordenação de projetos'),
  ].join('')
  const objs=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 418] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Length '+body.length+' >>\nstream\n'+body+'endstream',
  ]
  let doc='%PDF-1.7\n%\xE2\xE3\xCF\xD3\n'
  let table='xref\n0 7\n0000000000 65535 f \n'
  objs.forEach((obj,i)=>{
    table+=String(doc.length).padStart(10,'0')+' 00000 n \n'
    doc+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  })
  return Buffer.from(doc+table+'trailer\n<< /Root 1 0 R /Size 7 >>\nstartxref\n'+doc.length+'\n%%EOF\n','latin1')
}

const context=await chromium.launchPersistentContext('',{
  channel:'chromium', headless:true, locale:'pt-BR',colorScheme:'dark', reducedMotion:'reduce',
  viewport:{width:1280,height:800},args:['--disable-extensions-except='+dist,'--load-extension='+dist]
})
const errors=[]
const capture=async (page,file)=>page.screenshot({path:join(out,file+'.png'),animations:'disabled'})
const asset=(file,type)=>'data:'+type+';base64,'+readFileSync(file).toString('base64')
const logo=asset('../../assets/emblema.png','image/png')
const font=asset('public/fonts/inter.woff2','font/woff2')
try{
  context.setDefaultTimeout(11000)
  context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)))
  await context.route(/^https?:/,route=>{errors.push('Rede externa inesperada');return route.abort()})
  const cert={...fixture.certificates[0],name:'MARINA ALMEIDA',issuer:'AC Demonstração',document:null,
    notAfter:'2027-12-01T12:00:00Z',type:'A1',canSign:true,icpBrasil:false,status:'ready',id:'B'.repeat(58)+'3D92A7'}
  await context.addInitScript(({url,version,cert})=>{
    if(location.href.split('?')[0]!==url)return
    chrome.runtime.connectNative=()=>{
      let message
      return {onMessage:{addListener(fn){message=fn}},onDisconnect:{addListener(){}},disconnect(){},
        postMessage(request){
          if(!['getVersion','listCertificates'].includes(request.action))throw new Error('Ação de demonstração inesperada')
          queueMicrotask(()=>message({requestId:request.requestId,success:true,operationStatus:'idle',
            error:null,errorCode:null,data:request.action==='getVersion'?version:[cert]}))
        }}
    }
  },{url,version:fixture.version,cert})
  const page=await context.newPage()
  await page.setViewportSize({width:428,height:578})
  await page.goto(url)
  await expect(page.getByText('Conectado',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Certificado digital')).toHaveValue(cert.id)
  await page.evaluate(()=>document.fonts.ready)
  const noClip=async()=>expect(await page.locator('.home').evaluate(e=>e.scrollHeight-e.clientHeight)).toBeLessThanOrEqual(1)
  await noClip()
  await capture(page,'inicio-escuro')
  await page.emulateMedia({colorScheme:'light'})
  await page.locator('html[data-theme=light]').waitFor()
  await capture(page,'inicio-claro')
  await page.getByRole('button',{name:'Configurações'}).click()
  await page.getByText('Sobre o Magnum Sign',{exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Apoiar o projeto'}).click()
  const dialog=page.getByRole('dialog',{name:'Apoiar o Magnum Sign'})
  await expect(dialog.getByRole('link',{name:'Doar pela Stripe'})).toHaveAttribute('href','https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603')
  await capture(page,'apoio')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog',{name:'Configurações'})).toBeVisible()
  await page.close()

  const editor=await context.newPage()
  await editor.goto(url+'?editor')
  await expect(editor.getByLabel('Certificado digital')).toHaveValue(cert.id)
  await editor.locator('input[type=file]').setInputFiles({name:'Termo de entrega.pdf',mimeType:'application/pdf',buffer:demo()})
  const ready=async()=>editor.locator('.msv-page[data-page="1"] canvas[aria-busy=false]').first().waitFor()
  await ready()
  await editor.getByRole('button',{name:'Ajustar à página'}).click()
  await editor.getByRole('button',{name:'Adicionar assinatura'}).click()
  await editor.locator('.msv-seal image').waitFor()
  await ready()
  await editor.evaluate(()=>document.fonts.ready)
  await editor.mouse.move(2,2)
  await capture(editor,'02-editor')
  await editor.emulateMedia({colorScheme:'light'})
  await editor.locator('html[data-theme=light]').waitFor()
  await capture(editor,'editor-claro')
  await editor.getByRole('button',{name:'Configurações'}).click()
  await editor.getByText('Aparência da assinatura',{exact:true}).click()
  await editor.getByText('Geral',{exact:true}).click()
  await editor.getByLabel('Modelo').selectOption('premium')
  await editor.locator('dialog svg.msv-preview').waitFor()
  await capture(editor,'03-personalizacao')
  await editor.close()

  const art=await context.newPage()
  const popup=asset(join(out,'inicio-claro.png'),'image/png')
  const render=async(width,height,name,markup)=>{
    await art.setViewportSize({width,height})
    await art.setContent('<!doctype html><meta charset="utf-8"><style>'+ `
    @font-face {font-family:Inter;src:url(${font}) format("woff2");font-weight:100 900}
    *{box-sizing:border-box} body{margin:0;overflow:hidden;color:white;font-family:Inter,sans-serif;
    background:radial-gradient(ellipse at 72% 0,#254266 0,transparent 54%),linear-gradient(140deg,#0a1930,#061326 58%,#0d2542);
    display:flex;align-items:center;justify-content:center;width:100vw;height:100vh}
    .waves{position:absolute;inset:0;z-index:-1} .copy{width:620px;padding-right:32px}
    .brand{display:flex;align-items:center;gap:17px;font-size:32px;letter-spacing:-1.35px;font-weight:670}
    .brand img{width:66px;height:66px;border-radius:23%} .gold{color:#f5c679}
    h1{letter-spacing:-3.8px;font-size:68px;font-weight:660;line-height:1.08;margin:44px 0 20px}
    p{font-size:24px;line-height:1.42;margin:0;color:#c4d1e2;max-width:475px}
    .actual{border-radius:20px;box-shadow:0 36px 70px #0007,0 0 0 1px #ffffff38}
    .logo{width:54vmin;border-radius:22%;box-shadow:0 5vmin 11vmin #01081788,0 0 38vmin #b5d6ff42}
    .meta{font-size:15px;letter-spacing:.3px;color:#e5c892;margin-top:34px;font-weight:530}
    `+'</style><body><svg class="waves" width="100%" height="100%" viewBox="0 0 1280 800" preserveAspectRatio="none">'+
      Array.from({length:17},(_,i)=>'<path d="M-100 '+(606+i*12)+' C 330 '+(1050+i*13)+', 940 '+(730-i*22)+', 1390 '+(70+i*26)+'" fill="none" stroke="#eebe75" opacity="'+(.11+i*.006)+'" stroke-width="1.3"/>').join('')+
      '</svg>'+markup+'</body>')
    await art.evaluate(()=>document.fonts.ready)
    await capture(art,name)
  }
  await render(1280,800,'01-inicio',`<section class="copy"><div class="brand"><img src="${logo}"><span>Magnum <span class="gold">Sign</span></span></div>
    <h1>Assine PDFs<br>no seu <span class="gold">Chrome.</span></h1><p>Abra o documento, escolha o certificado e posicione sua assinatura.</p>
    <div class="meta">Windows x64 &nbsp; · &nbsp; Requer o Magnum Sign Core</div></section>
    <img class="actual" src="${popup}" width="428" height="578">`)
  for(const [width,height] of [[440,280],[1400,560]]){
    await render(width,height,'banner-'+width+'x'+height,'<img class="logo" src="'+logo+'">')
  }
  copyFileSync(join(dist,'icons/128.png'),join(out,'icone-128.png'))
  assert.deepEqual(errors,[])
  console.log('Loja: telas geradas com dados de demonstração, sem rede externa ou assinatura.')
}finally{await context.close()}
