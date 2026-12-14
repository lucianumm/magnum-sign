import {chromium} from '@playwright/test'
import {resolve,join} from 'node:path'
import {mkdirSync,readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const path=resolve('dist')
const key=JSON.parse(readFileSync(join(path,'manifest.json'))).key
const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
const url='chrome-extension://'+id+'/index.html'
const screenshots=resolve(process.env.MAGNUM_SHOTS||'../../artifacts/ui')
mkdirSync(screenshots,{recursive:true})
const context=await chromium.launchPersistentContext('',{headless:true,channel:'chromium',args:['--disable-extensions-except='+path,'--load-extension='+path]})
const errors=[]
async function start(width,height,extra=''){
 const p=await context.newPage()
 await p.setViewportSize({width,height})
 p.setDefaultTimeout(8000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,110))})
 await p.goto(url+extra)
 return p
}
const capture=async(p,n)=>p.screenshot({path:join(screenshots,n+'.png'),animations:'disabled',mask:[p.locator('.switchCert'),p.locator('.cert .truncate')]})
try{
 const p=await start(428,578)
 await p.getByText('Selecionar documento').waitFor()
 await p.waitForSelector('button:has-text("Atualizar"):enabled, button:has-text("Verificar novamente"):enabled')
 await capture(p,'home')
 await p.getByRole('button',{name:'Apoiar o projeto'}).click()
 const donation=p.getByRole('dialog',{name:'Apoiar o Magnum Sign'})
 await donation.getByText('Doação anônima para o público').waitFor()
 const stripe=donation.getByRole('link',{name:'Doar pela Stripe'})
 assert.equal(await stripe.getAttribute('href'),'https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603')
 assert.equal(await stripe.getAttribute('target'),'_blank')
 assert.match(await stripe.getAttribute('rel'), /noreferrer/)
 await capture(p,'doacao')
 await p.keyboard.press('Escape')
 await donation.waitFor({state:'hidden'})
 await p.getByRole('button',{name:'Configurações'}).click()
 await p.getByLabel('Tema').selectOption('dark')
 await p.getByText('Salvar configurações').click()
 await p.locator('html[data-theme=dark]').waitFor()
 await capture(p,'dark')
 await p.getByRole('button',{name:'Configurações'}).click()
 await p.getByLabel('Tema').selectOption('light')
 await p.getByText('Salvar configurações').click()
 await p.setViewportSize({width:760,height:590})
 await p.locator('input[type=file]').setInputFiles({name:'exemplo.pdf',mimeType:'application/pdf',buffer:Buffer.from('corrompido')})
 await p.getByText(/cabeçalho PDF/).waitFor()
 await p.locator('input[type=file]').setInputFiles({name:'Instrumento particular.pdf',mimeType:'application/pdf',buffer:readFileSync(process.env.MAGNUM_TEST_PDF||'../../artifacts/pdf-test/original.pdf')})
 await p.locator('.msv-page[data-page="1"] canvas[aria-busy=false]').first().waitFor()
 await p.getByRole('button',{name:'Ajustar à página'}).click()
 await p.getByText('Adicionar assinatura',{exact:false}).first().click()
 const seal=p.locator('.msv-seal')
 await seal.waitFor()
 await capture(p,'viewer')
 await seal.focus()
 await p.keyboard.press('ArrowUp')
 await p.getByRole('button',{name:'Miniaturas'}).click()
 await p.getByRole('button',{name:'Girar visualização'}).click()
 await p.getByRole('button',{name:'Aumentar zoom'}).click()
 await p.locator('.msv-page[data-page="1"] canvas[aria-busy=false]').first().waitFor()
 await capture(p,'tools')
 await p.close()
 const restored=await start(760,590)
 await restored.locator('.msv-seal').waitFor()
 await restored.getByRole('button',{name:'Fechar PDF'}).click()
 await restored.getByText('Selecionar documento').waitFor()
 await restored.reload()
 await restored.getByText('Selecionar documento').waitFor()
 assert.deepEqual(errors,[])
 console.log('Chrome MV3: popup, temas, PDF inválido, PDF real, selo, teclado, zoom, rotação, miniaturas, restauração e limpeza OK')
} catch(e){
 console.error(errors)
 const p=context.pages().at(-1)
 if(p&&!p.isClosed())await capture(p,'diagnostic')
 throw e
}finally{await context.close()}
