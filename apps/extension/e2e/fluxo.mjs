// Chrome for Testing only. No Native Messaging installation is needed.
// BrowserTranscriptTests creates the PDF bytes, CMS and server data in .NET.
// This adapter replays that data and injects transport failures in this test only.
import core from '../core.json' with { type: 'json' }
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const fixturePath = resolve(process.env.MAGNUM_FLOW_FIXTURE || '../../artifacts/fluxo.json')
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8').replace(/^\uFEFF/, ''))
const dist = resolve(process.env.MAGNUM_FLOW_DIST || 'dist')
const { key } = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
const hash = (data) => createHash('sha256').update(data).digest('hex').toUpperCase()
const id = hash(Buffer.from(key, 'base64'))
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
const url = 'chrome-extension://' + id + '/index.html'
const pdf = Buffer.from(fixture.input, 'base64')
const expected = fixture.cases.approve.validatePdfSignature
assert.equal(fixture.kind, 'magnum-test-only-v1')
assert.equal(fixture.version.version, core.version)
assert.equal(id, core.extensionId)
assert.equal(fixture.certificates[0].name, 'Teste efêmero')
assert.equal(fixture.certificates[0].icpBrasil, false)
assert.equal(hash(pdf), fixture.start.sha256)
assert.ok(expected.reports.every((s) => s.integrity && s.coversWholeDocument))
const output = resolve(process.env.MAGNUM_SHOTS || '../../artifacts/ui')
mkdirSync(output, { recursive: true })
const downloadsPath = mkdtempSync(join(output, 'download-'))
const browser = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  acceptDownloads: true,
  downloadsPath,
  viewport: { width: 760, height: 590 },
  args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
})
browser.setDefaultTimeout(10000)
const failures = []
const calls = []
const requestIds = new Set()
const started = new Set()
const sessions = new Map()
let scenario = 'inspect'
let canApprove = false
const count = (action) => calls.filter((c) => c === action).length
const errors = []
const modal = (page) => page.getByRole('dialog')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const canvas = (page) => page.locator('.msv-page[data-page="1"] canvas[aria-busy=false]').first()
const review = (page) => button(page, 'Revisar e assinar')
async function expectLandscape(page) {
  await expect
    .poll(
      async () => {
        const rect = await page.locator('.msv-page[data-page="1"]').boundingBox()
        return rect && rect.width > rect.height
      },
      { message: 'A página deve manter a rotação em paisagem' },
    )
    .toBe(true)
  await canvas(page).waitFor()
}

function respond(port, request) {
  const { action, payload, requestId, sessionId, protocolVersion, timestamp } = request
  assert.equal(protocolVersion, 1)
  assert.match(requestId, /^[0-9a-f-]{36}$/i)
  assert.ok(!requestIds.has(requestId))
  requestIds.add(requestId)
  assert.ok(Math.abs(Date.now() - Date.parse(timestamp)) < 300000)
  assert.ok(Buffer.byteLength(JSON.stringify(request)) <= 786432)
  calls.push(action)
  const answer = (data, operationStatus = 'idle', error = null) => ({
    requestId,
    success: !error,
    data,
    operationStatus,
    errorCode: error?.errorCode ?? null,
    error: error?.error ?? null,
  })
  if (action === 'getVersion') return answer(fixture.version)
  if (action === 'listCertificates') return answer(fixture.certificates)
  if (action === 'createSigningSession') {
    assert.deepEqual(payload, fixture.start)
    assert.ok(!started.has(scenario), 'Repetição indevida de sessão de teste')
    started.add(scenario)
    const transcript = fixture.cases[scenario]
    sessions.set(port, { scenario, transcript, received: 0, next: 0, status: 'receiving' })
    return answer(transcript.createSigningSession, 'receiving')
  }
  const state = sessions.get(port)
  assert.ok(state, 'Porta sem sessão: ' + action)
  const t = state.transcript
  assert.equal(sessionId, t.createSigningSession.sessionId)
  switch (action) {
    case 'appendDocumentChunk': {
      assert.equal(state.status, 'receiving')
      assert.equal(payload.index, state.next++)
      const block = Buffer.from(payload.base64, 'base64')
      assert.ok(block.equals(pdf.subarray(state.received, state.received + block.length)))
      state.received += block.length
      const ack = t.appendDocumentChunk[payload.index]
      assert.equal(state.received, ack.received)
      if (state.received === pdf.length) state.status = 'received'
      return answer(ack, state.status)
    }
    case 'preparePdf': {
      assert.equal(state.status, 'received')
      const actual = structuredClone(payload)
      for (const k of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(actual.options[k] - fixture.prepare.options[k]) < 0.0001, 'Geometria: ' + k)
        actual.options[k] = fixture.prepare.options[k]
      }
      assert.deepEqual(actual, fixture.prepare)
      state.status = 'prepared'
      return answer(t.preparePdf, state.status)
    }
    case 'signPdf':
      assert.ok(canApprove, 'Tentativa de assinatura sem clique explícito')
      canApprove = false
      assert.equal(state.status, 'prepared')
      assert.deepEqual(payload, { binding: t.preparePdf.binding, confirmed: true })
      if (state.scenario === 'disconnect') return null
      if (state.scenario === 'decline') return answer(null, 'failed', t.error)
      state.status = 'verified'
      state.part = 0
      return answer(t.signPdf, state.status)
    case 'validatePdfSignature':
      assert.equal(state.status, state.scenario === 'inspect' ? 'received' : 'verified')
      return answer(t.validatePdfSignature, state.status)
    case 'readResultChunk': {
      assert.equal(state.status, 'verified')
      assert.equal(payload.index, state.part++)
      const block = { ...t.readResultChunk[payload.index] }
      if (state.scenario === 'corrupt' && payload.index === t.readResultChunk.length - 1) {
        const altered = Buffer.from(block.base64, 'base64')
        altered[altered.length - 1] ^= 1
        block.base64 = altered.toString('base64')
      }
      return answer(block, state.status)
    }
    case 'cancelOperation':
    case 'cleanupSession':
      sessions.delete(port)
      return answer({ cleared: true })
    default:
      assert.fail('Comando inesperado: ' + action)
  }
}

async function attachReplay() {
  // Keep the page, storage, service worker, PDF.js and downloads APIs real.
  await browser.route(/^https?:/, (route) => {
    errors.push('Acesso inesperado à rede')
    return route.abort()
  })
  browser.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  await browser.exposeBinding('magnumTestReplay', ({ page }, port, req) => {
    try {
      assert.equal(page.url().split('?')[0], url)
      return respond(port, req)
    } catch (err) {
      failures.push(err)
      return null
    }
  })
  await browser.addInitScript(
    ({ url }) => {
      if (location.href.split('?')[0] !== url) return
      chrome.runtime.connectNative = (name) => {
        if (name !== 'com.magnum.sign') throw new Error('Identificador inesperado')
        const port = crypto.randomUUID()
        let message,
          closed,
          disconnected = false
        return {
          onMessage: {
            addListener(f) {
              message = f
            },
          },
          onDisconnect: {
            addListener(f) {
              closed = f
            },
          },
          disconnect() {
            disconnected = true
          },
          async postMessage(request) {
            if (disconnected) throw new Error('Porta fechada')
            const answer = await globalThis.magnumTestReplay(port, request)
            if (disconnected) return
            if (!answer) {
              disconnected = true
              closed()
              return
            }
            message(answer)
          },
        }
      }
    },
    { url },
  )
}

async function loadDocument(page) {
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: fixture.start.name, mimeType: 'application/pdf', buffer: pdf })
  await canvas(page).waitFor()
  await expect(review(page)).toBeDisabled()
  await page.getByText('Adicionar assinatura', { exact: false }).first().click()
  await expect(review(page)).toBeEnabled()
}

async function approve(page) {
  await expect(modal(page)).toHaveAccessibleName('Revisar assinatura')
  await expect(modal(page)).toContainText('Teste efêmero')
  await expect(modal(page)).toContainText(fixture.start.name)
  await expect(modal(page).locator('code')).toHaveText(fixture.start.sha256)
  const previous = count('signPdf')
  canApprove = true
  await button(page, 'Confirmar e assinar').click()
  await expect.poll(() => count('signPdf')).toBe(previous + 1)
  assert.ok(!canApprove)
}

async function run() {
  await attachReplay()
  const popup = await browser.newPage()
  await popup.goto(url)
  await expect(popup.getByLabel('Certificado digital')).toHaveValue(fixture.prepare.certificateId)
  await button(popup, 'Configurações').click()
  await popup.getByLabel('Perguntar onde salvar').uncheck()
  await button(popup, 'Salvar configurações').click()
  await loadDocument(popup)
  // The viewport may rotate after placement. The PDF coordinates and seal
  // angle still have to match the original, approved rectangle.
  await button(popup, 'Girar visualização').click()
  await expectLandscape(popup)
  await button(popup, 'Verificar assinaturas do documento').click()
  await expect(modal(popup)).toContainText('Não há campos assinados')
  await button(popup, 'Fechar').click()

  scenario = 'cancel'
  const opened = browser.waitForEvent('page')
  await review(popup).click()
  const editor = await opened
  await expect(modal(editor)).toHaveAccessibleName('Revisar assinatura')
  await expectLandscape(editor)
  await editor.screenshot({path:join(output,'revisao-efemera.png'),animations:'disabled'})
  await button(editor, 'Cancelar').click()
  await expect(modal(editor)).toHaveCount(0)
  await expectLandscape(editor)
  await expect.poll(() => count('cleanupSession')).toBe(1)
  await expect.poll(() => count('cancelOperation')).toBe(1)
  assert.equal(count('signPdf'), 0)

  scenario = 'decline'
  await review(editor).click()
  await approve(editor)
  await expect(editor.getByRole('alert')).toContainText(fixture.cases.decline.error.error)
  await expect(editor.locator('.finished')).toHaveCount(0)
  assert.equal(count('readResultChunk'), 0)
  await button(editor, 'Fechar aviso').click()

  scenario = 'approve'
  await review(editor).click()
  await approve(editor)
  await expect(editor.getByRole('heading', { name: 'PDF assinado', exact: true })).toBeVisible()
  await expect(editor.getByLabel('Nome do arquivo')).toHaveValue('contrato_assinado.pdf')
  await expect(editor.locator('.finished')).toContainText('Não atestada')
  await editor.screenshot({path:join(output,'resultado-efemero.png'),animations:'disabled'})
  await button(editor, 'Apoiar o projeto').click()
  await expect(modal(editor)).toContainText('Doação anônima para o público')
  await button(editor, 'Fechar').click()
  await expect(button(editor, 'Salvar PDF assinado')).toBeEnabled()
  await button(editor, 'Ver detalhes').click()
  await expect(modal(editor)).toContainText(expected.sha256)
  await expect(modal(editor)).toContainText('Arquivo completo')
  await button(editor, 'Fechar').click()
  await button(editor, 'Abrir documento').click()
  await canvas(editor).waitFor()
  await expect(editor.locator('.msv-seal')).toHaveCount(0)
  await button(editor, 'Voltar ao resultado').click()
  await editor.reload()
  await expect(editor.getByLabel('Nome do arquivo')).toHaveValue('contrato_assinado.pdf')
  assert.equal(count('signPdf'), 2)
  await button(editor, 'Salvar PDF assinado').click()
  await expect(editor.getByText(/Salvo · salvar outra cópia/)).toBeVisible({ timeout: 15000 })
  const files = readdirSync(downloadsPath)
  assert.equal(files.length, 1, 'O perfil de teste deve ter um único download')
  const saved = readFileSync(join(downloadsPath, files[0]))
  assert.equal(hash(saved), expected.sha256)
  assert.ok(saved.subarray(0, pdf.length).equals(pdf))
  const history = await editor.evaluate(async () => (await chrome.storage.local.get('history')).history ?? [])
  assert.deepEqual(history, [], 'O histórico deve estar desativado por padrão')
  await button(editor, 'Assinar outro documento').click()

  for (const failure of ['corrupt', 'disconnect']) {
    scenario = failure
    await loadDocument(editor)
    await review(editor).click()
    await approve(editor)
    await expect(editor.getByRole('alert')).toContainText('Confira o documento antes de repetir')
    await expect(editor.locator('.finished')).toHaveCount(0)
    await expect(review(editor)).toBeDisabled()
    const previous = count('signPdf')
    await editor.reload()
    await expect(modal(editor)).toHaveAccessibleName('Operação interrompida')
    await button(editor, 'Fechar').click()
    await canvas(editor).waitFor()
    await expect(review(editor)).toBeDisabled()
    assert.equal(count('signPdf'), previous)
    await button(editor, 'Fechar PDF').click()
    await expect(button(editor, 'Selecionar documento')).toBeVisible()
  }
  assert.equal(count('signPdf'), 4)
  assert.equal(started.size, 6)
  assert.equal(readdirSync(downloadsPath).length, 1)
  await editor.close()
  const other = await browser.newPage()
  await other.goto(url)
  await expect(other.getByLabel('Certificado digital')).toHaveValue(fixture.prepare.certificateId)
  await loadDocument(other)
  await button(other, 'Girar visualização').click()
  await expectLandscape(other)
  const expanded = browser.waitForEvent('page')
  await button(other, 'Ampliar em janela').click()
  const large = await expanded
  await expectLandscape(large)
  await expect(large.locator('.msv-seal')).toBeVisible()
  await expect(review(large)).toBeEnabled()
  await expect(modal(large)).toHaveCount(0)
  assert.equal(count('signPdf'), 4)
  await button(large, 'Fechar PDF').click()
  await expect(button(large, 'Selecionar documento')).toBeVisible()
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [])
  console.log(
    'Chrome com transcrição .NET: revisão, recusa, download íntegro, sessão, adulteração, desconexão, rotação e janela ampliada OK',
  )
}

try {
  await run()
} catch (e) {
  if (failures.length) console.error(failures)
  console.error('Mensagens recebidas:', calls.join(' → '), errors)
  throw e
} finally {
  await browser.close()
}
