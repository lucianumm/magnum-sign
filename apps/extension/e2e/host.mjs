// This smoke test requires an installed release and a well-known ephemeral test PDF.
// No approval or private-key operation is requested. No certificate fields are printed.
import core from '../core.json' with { type: 'json' }
import { chromium, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const dist=resolve(process.env.MAGNUM_INSTALLED_EXTENSION||'dist')
const manifest=JSON.parse(readFileSync(join(dist,'manifest.json'),'utf8'))
const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
assert.equal(id,core.extensionId)
const sample=join(process.env.MAGNUM_TEST_ARTIFACTS||'../../artifacts/pdf-test','double.pdf')
const bytes=readFileSync(sample)
const holder=Buffer.from('Magnum Sign TESTE LOCAL').toString('hex')
assert(bytes.includes(Buffer.from(holder)) || bytes.includes(Buffer.from(holder.toUpperCase())),'Use somente o PDF efêmero duplamente assinado pelo teste .NET.')
const browser=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:['--disable-extensions-except='+dist,'--load-extension='+dist]})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(30000)
 await page.goto('chrome-extension://'+id+'/index.html')
 const connected = async () => {
   await expect(page.locator('.connection.ok')).toHaveAttribute('title','Magnum Sign Core '+core.version,{timeout:30000})
   await expect(page.getByRole('alert')).toHaveCount(0)
 }
 await connected()
 const options = page.locator('select[aria-label="Certificado digital"] option:not([value=""])')
 const count = await options.count()
 if (!count) await expect(page.getByText('Nenhum certificado encontrado')).toBeVisible()
 await page.getByRole('button',{name:'Atualizar',exact:true}).click()
 await connected()
 assert.equal(await options.count(),count)
 await page.reload()
 await connected()
 assert.equal(await options.count(),count)
 console.log('Core '+core.version+' respondeu na abertura, atualização e recarga. Certificados listados: '+count)
 await page.locator('input[type=file]').setInputFiles({name:'teste-duplo.pdf',mimeType:'application/pdf',buffer:bytes})
 await page.locator('.msv-page canvas[aria-busy=false]').first().waitFor()
 await page.getByRole('button',{name:'Atualizar certificados',exact:true}).click()
 await connected()
 assert.equal(await options.count(),count)
 await page.getByRole('button',{name:'Verificar assinaturas do documento'}).click()
 const dialog=page.getByRole('dialog')
 await expect(dialog.getByText('Confirmada',{exact:true})).toHaveCount(2,{timeout:30000})
 await expect(dialog.getByText('Arquivo completo',{exact:true})).toHaveCount(1)
 await dialog.getByRole('button',{name:'Fechar',exact:true}).click()
 await page.getByRole('button',{name:'Fechar PDF',exact:true}).click()
 await page.getByText('Selecionar documento').waitFor()
 console.log('Chrome → com.magnum.sign → Chrome. Integridade das duas revisões confirmada.')
}finally{await browser.close()}
