// Run only before installation on a disposable runner. No calls are mocked here.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import core from '../core.json' with { type: 'json' }

const mode = process.argv[2]
assert.ok(['missing', 'forbidden'].includes(mode))
const dist = process.env.MAGNUM_INSTALLED_EXTENSION
assert.ok(dist)
const browser = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'pt-BR',
  viewport: { width: 428, height: 578 },
  args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
})
try {
  const page = await browser.newPage()
  await page.goto('chrome-extension://' + core.extensionId + '/index.html')
  const blocked = mode === 'forbidden'
  const diagnosis = blocked ? 'Acesso ao Core bloqueado' : 'Core não encontrado'
  await expect(page.getByText(diagnosis, { exact: true })).toBeVisible()
  await expect(page.locator('.connection')).toHaveText('Desconectado')
  await expect(page.getByText(/resultado da assinatura/i)).toHaveCount(0)
  const name = blocked ? 'Corrigir conexão' : 'Instalar componente'
  await page.getByRole('button', { name, exact: true }).click()
  const help = page.getByRole('dialog')
  await expect(help.getByRole('link', { name: /Baixar Core/ })).toHaveAttribute('href',
    'https://github.com/lucianumm/magnum-sign/releases/download/v0.3.0/Magnum-Sign-Core-Chrome-0.2.0-x64.msi')
  await help.getByRole('button', { name: 'Verificar novamente' }).click()
  await expect(page.getByText(diagnosis, { exact: true })).toBeVisible()
  console.log('Diagnóstico do Chrome confirmado antes da instalação:', diagnosis)
} finally {
  await browser.close()
}
