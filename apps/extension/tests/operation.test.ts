import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { choose, useApp, type State } from '../src/stores/app'
import { unchanged } from '../src/signing/operation'
import { assertRelease, digest } from '../src/services/native'
import { amend, checkpoint, expire, forget, put, recover, setPending } from '../src/services/vault'
import { defaultView, position, type Certificate, type Prepared, type Results } from '../src/types'
import { safeName, signedName } from '../src/utils/files'
import { validEndpoint } from '../src/settings/Preferences'

const cert: Certificate = {
  id: 'B'.repeat(64),
  name: 'Certificado de teste',
  document: null,
  company: null,
  responsible: null,
  issuer: 'Teste local',
  subject: '',
  issuerDn: '',
  serial: '01',
  thumbprint: 'A'.repeat(40),
  notBefore: '',
  notAfter: '',
  algorithm: 'RSA',
  purposes: [],
  policies: [],
  hasKey: true,
  chain: 'trusted',
  revocation: 'good',
  provider: null,
  type: 'A1',
  status: 'ready',
  canSign: true,
  icpBrasil: false,
}
const pos = { page: 1, x: 10.1, y: 20.3, width: 200, height: 90, rotation: 90 }
const file = { name: 'exemplo.pdf', bytes: new TextEncoder().encode('%PDF-1.7') }
const before: State = {
  ...useApp.getState(),
  link: 'ready',
  certs: [cert],
  selected: cert.id,
  file,
  pos,
}
const info: Prepared = {
  binding: '1'.repeat(64),
  info: { pageCount: 1, signatureCount: 0, warnings: [] },
  certificate: cert,
  sha256: '2'.repeat(64),
}
const signed = new Uint8Array([...file.bytes, 1, 2, 3, 4])
const result: Results = {
  certificate: cert,
  sha256: '3'.repeat(64),
  size: signed.length,
  reports: [
    {
      name: 'Campo',
      thumbprint: cert.thumbprint,
      integrity: true,
      coversWholeDocument: true,
      revision: 1,
      date: null,
      policy: 'PAdES',
      timestamp: '',
      chain: 'trusted',
      revocation: 'good',
    },
  ],
}

describe('Escolha de certificado e revisão', () => {
  const second = { ...cert, id: 'D'.repeat(64) }
  const expired = { ...cert, status: 'expired', canSign: false }

  it('seleciona o único apto, mas permite consultar o expirado', () => {
    expect(choose([expired, second], '', '')).toBe(second.id)
    expect(choose([expired, second], expired.id, '')).toBe(expired.id)
  })
  it('preserva a escolha explícita e não substitui a chave após remoção', () => {
    expect(choose([cert, second], cert.id, second.id)).toBe(cert.id)
    expect(choose([second], cert.id, second.id)).toBe('')
  })
  it('exige escolha entre credenciais aptas, exceto se há preferência disponível', () => {
    expect(choose([cert, second], '', '')).toBe('')
    expect(choose([cert, second], '', second.id)).toBe(second.id)
  })
  it('invalida a revisão quando dados ou estado mudam', () => {
    expect(unchanged(before, before)).toBe(true)
    const changes: Partial<State>[] = [
      { certs: [expired] },
      { pos: { ...pos, x: 100 } },
      { selected: second.id },
      { file: { ...file } },
      { settings: { ...before.settings, online: true } },
      { uncertain: true },
      { result },
      { link: 'failed' },
    ]
    for (const patch of changes) expect(unchanged(before, { ...before, ...patch })).toBe(false)
  })
  it('confere limites de página e ângulos da transformação', () => {
    for (const page of [0, 1001]) expect(position.safeParse({ ...pos, page }).success).toBe(false)
    for (const rotation of [45, 180.1, 360])
      expect(position.safeParse({ ...pos, rotation }).success).toBe(false)
    for (const rotation of [0, 90, 180, 270])
      expect(position.safeParse({ ...pos, rotation }).success).toBe(true)
  })
})

describe('Liberação do resultado', () => {
  it('confere o prefixo original mesmo com uma resposta marcada como válida', () => {
    expect(() => assertRelease(file.bytes, info, result, signed)).not.toThrow()
    const altered = signed.slice()
    altered[0] ^= 1
    expect(() => assertRelease(file.bytes, info, result, altered)).toThrow(/preservada/)
    expect(() => assertRelease(file.bytes, info, result, file.bytes)).toThrow(/revisão/)
  })
  it('exige mesma identidade, revisão atual íntegra e uma única cobertura integral', () => {
    const r = result.reports[0]
    for (const invalid of [
      { ...result, certificate: { ...cert, id: 'D'.repeat(64) } },
      { ...result, reports: [{ ...r, thumbprint: 'E'.repeat(40) }] },
      { ...result, reports: [{ ...r, integrity: false }] },
      { ...result, reports: [{ ...r, coversWholeDocument: false }] },
      { ...result, reports: [r, r] },
    ])
      expect(() => assertRelease(file.bytes, info, invalid, signed)).toThrow(/integridade/)
    const two = { ...info, info: { ...info.info, signatureCount: 1 } }
    expect(() => assertRelease(file.bytes, two, { ...result, reports: [r, r] }, signed)).toThrow(
      /integridade/,
    )
    expect(() =>
      assertRelease(
        file.bytes,
        two,
        {
          ...result,
          reports: [{ ...r, coversWholeDocument: false }, r],
        },
        signed,
      ),
    ).not.toThrow()
  })
  it('mantém o sufixo em nomes longos e neutraliza caminhos', () => {
    expect(safeName(signedName('x'.repeat(200) + '.PDF'))).toMatch(/_assinado\.pdf$/)
    expect(safeName('../pasta\\contrato.PDF')).not.toMatch(/[\\/]/)
    expect(safeName('CON.pdf')).toBe('documento.pdf')
    expect(safeName('contrato\u202Efdp')).toBe('contrato_fdp.pdf')
  })
  it('rejeita endereços TSA obviamente inadequados antes de salvar', () => {
    for (const endpoint of [
      'http://tsa.example.com',
      'https://user:password@tsa.example.com',
      'https://127.0.0.1',
      'https://[::1]',
      'https://service.home.arpa/test',
      'https://host.local',
      'https://host.localhost',
      'https://tsa.example.com:80',
      'https://tsa.example.com/a b',
      'https://tsa.example.com/#a',
      'https://tsa.example.com/\\test',
      'https://não.example.org',
    ])
      expect(validEndpoint(endpoint)).toBe(false)
    expect(validEndpoint('https://tsa.example.com:443/time?version=1')).toBe(true)
    expect(validEndpoint('')).toBe(true)
  })
})

// Only the browser persistence adapters are replaced. Encryption, digests and
// generation checks run against real Web Crypto and the production vault.
describe('Cópia de recuperação', () => {
  let stored: ArrayBuffer | undefined
  let metadata: { draft?: { id: string; expires: number; uncertain: boolean } }
  beforeEach(() => {
    stored = undefined
    metadata = {}
    vi.stubGlobal('chrome', {
      storage: {
        session: {
          get: async () => structuredClone(metadata),
          set: async (data: typeof metadata) => {
            metadata = structuredClone(data)
          },
          remove: async () => {
            metadata = {}
          },
        },
      },
      alarms: { create: async () => {}, clear: async () => {} },
    })
    vi.stubGlobal('indexedDB', {
      open() {
        const db = {
          onsuccess: () => {},
          result: {
            close() {},
            transaction() {
              const tx = {
                oncomplete: () => {},
                objectStore: () => ({
                  put(data: ArrayBuffer) {
                    stored = data.slice(0)
                  },
                  clear() {
                    stored = undefined
                  },
                  get() {
                    return { result: stored }
                  },
                }),
              }
              queueMicrotask(() => tx.oncomplete())
              return tx
            },
          },
        }
        queueMicrotask(() => db.onsuccess())
        return db
      },
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('guarda bytes cifrados e recupera posição, zoom e rotação independente do selo', async () => {
    await put(file, cert.id, pos)
    expect(new Uint8Array(stored!).slice(0, file.bytes.length)).not.toEqual(file.bytes)
    const view = { turn: 180, zoom: 1.25 }
    await amend({ view })
    expect(await recover()).toMatchObject({ file, selected: cert.id, pos, view, uncertain: false })
    await forget()
    expect(stored).toBeUndefined()
    expect(await recover()).toBeNull()
  })
  it('recusa adulteração e invalida a chave da sessão', async () => {
    await put(file, cert.id, pos)
    new Uint8Array(stored!)[1] ^= 1
    await expect(recover()).rejects.toThrow(/recuperada/)
    expect(metadata.draft).toBeUndefined()
    expect(stored).toBeUndefined()
  })
  it('não aceita resultado restaurado sem resumo correspondente', async () => {
    await put({ ...file, bytes: signed }, cert.id, null, result)
    await expect(recover()).rejects.toThrow(/recuperada/)
    await put({ ...file, bytes: signed }, cert.id, null, { ...result, sha256: await digest(signed) })
    expect((await recover())?.result?.certificate.id).toBe(cert.id)
  })
  it('bloqueia segundo envio durante operação incerta e não altera o documento', async () => {
    await put(file, cert.id, pos)
    await setPending(true)
    await expect(setPending(true)).rejects.toThrow()
    await expect(checkpoint(before)).rejects.toThrow()
    await amend({ pos: null })
    expect(await recover()).toMatchObject({ uncertain: true, pos })
    await setPending(false)
    expect(await recover()).toMatchObject({ uncertain: false, pos })
  })
  it('uma janela desatualizada não modifica nem apaga a sessão de outra janela', async () => {
    await put(file, cert.id, pos)
    metadata.draft!.id = crypto.randomUUID()
    await expect(amend({ pos: null })).rejects.toThrow()
    await expect(checkpoint(before)).rejects.toThrow()
    await expect(setPending(true)).rejects.toThrow()
    await forget()
    expect(metadata.draft).toBeDefined()
  })
  it('renova uma cópia no fim do prazo e expira cópias inativas', async () => {
    await put(file, '', null)
    metadata.draft!.expires = Date.now() + 1000
    await checkpoint(before)
    expect(metadata.draft!.expires).toBeGreaterThan(Date.now() + 5 * 60 * 1000)
    expect(await recover()).toMatchObject({ pos, view: defaultView, selected: cert.id })
    metadata.draft!.expires = Date.now() - 1
    await expire()
    expect(stored).toBeUndefined()
    expect(metadata.draft).toBeUndefined()
  })
})
