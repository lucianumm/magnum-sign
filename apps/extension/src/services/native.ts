import { z } from 'zod'
import { core, desktop, openPort, type Port } from './platform'
import {
  certificate,
  prepared,
  report,
  results,
  type LocalFile,
  type Position,
  type Settings,
  type Prepared,
  type Results,
} from '../types'
const envelope = z.object({
  requestId: z.string().uuid(),
  success: z.boolean(),
  data: z.unknown(),
  errorCode: z.string().nullable(),
  error: z.string().nullable(),
  operationStatus: z.string(),
})
export class HostError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message)
  }
}
// Classify only known browser errors. Never forward arbitrary native diagnostics to the UI.
export function connectionError(message = ''): HostError {
  if (/forbidden|access (?:is )?denied|not allowed|proibido|acesso negado|não (?:é )?permitido/i.test(message))
    return new HostError(
      'O Chrome bloqueou o acesso ao Core. Confira a edição instalada e as políticas do navegador.',
      'FORBIDDEN',
    )
  if (/not found|not registered|host is not installed|não encontrado|não registrado/i.test(message))
    return new HostError('O Chrome não encontrou o Magnum Sign Core.', 'MISSING')
  if (/failed to start|não foi possível iniciar/i.test(message))
    return new HostError('O Core não iniciou. Verifique a instalação no Windows.', 'START_FAILED')
  return new HostError('A conexão com o Core foi interrompida. Atualize os certificados.', 'DISCONNECTED')
}

export async function digest(bytes: Uint8Array) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice().buffer))
    .toHex()
    .toUpperCase()
}

export function assertRelease(input: Uint8Array, info: Prepared, details: Results, bytes: Uint8Array) {
  const final = details.reports.at(-1)
  if (
    details.certificate.id !== info.certificate.id ||
    details.certificate.thumbprint !== info.certificate.thumbprint ||
    details.reports.length !== info.info.signatureCount + 1 ||
    !details.reports.every(
      (r, i) => r.integrity && r.coversWholeDocument === (i === details.reports.length - 1),
    ) ||
    !final?.coversWholeDocument ||
    final.legacySha1 ||
    final.thumbprint !== info.certificate.thumbprint
  )
    throw new HostError('O Core não comprovou a integridade final.', 'INTEGRITY')
  if (bytes.length !== details.size || bytes.length <= input.length)
    throw new HostError('O resultado não contém uma nova revisão.', 'SIZE')
  for (let i = 0; i < input.length; i++)
    if (bytes[i] !== input[i])
      throw new HostError('A revisão original do PDF não foi preservada.', 'INTEGRITY')
}
export class Native {
  private port: Port
  private pending?: {
    id: string
    resolve: (v: unknown) => void
    reject: (e: Error) => void
    timer: number
  }
  private sessionId?: string
  private closed?: HostError
  onIdleDisconnect?: (error: HostError) => void
  private step = 0
  constructor() {
    if (!desktop && chrome.runtime.id !== core.extensionId)
      throw new HostError('Use a extensão oficial da Chrome Web Store.', 'EXTENSION_ID')
    try {
      this.port = openPort()
    } catch (error) {
      throw connectionError(error instanceof Error ? error.message : '')
    }
    this.port.onDisconnect.addListener(() => {
      const msg = desktop ? '' : chrome.runtime.lastError?.message
      if (this.closed) return
      const error = connectionError(msg)
      const idle = !this.pending
      this.fail(error)
      if (idle) this.onIdleDisconnect?.(error)
    })
    this.port.onMessage.addListener((raw) => {
      const parsed = envelope.safeParse(raw)
      const p = this.pending
      if (!p || !parsed.success || parsed.data.requestId !== p.id) {
        this.fail(new HostError('Resposta inválida do componente.', 'PROTOCOL'))
        return
      }
      const r = parsed.data
      clearTimeout(p.timer)
      this.pending = undefined
      if (!r.success) p.reject(new HostError(r.error || 'Falha no componente.', r.errorCode || 'CORE'))
      else p.resolve(r.data)
    })
  }
  private fail(error: HostError) {
    if (this.closed) return
    this.closed = error
    if (this.pending) {
      clearTimeout(this.pending.timer)
      this.pending.reject(error)
      this.pending = undefined
    }
    this.port.disconnect()
  }
  close() {
    this.fail(new HostError('Comunicação encerrada.', 'CANCELLED'))
  }
  private async call<T>(
    action: string,
    payload: object,
    schema: z.ZodType<T>,
    timeout = 60000,
  ): Promise<T> {
    if (this.closed) throw this.closed
    if (this.pending) throw new HostError('Conexão indisponível. Reinicie a operação.', 'UNAVAILABLE')
    const id = crypto.randomUUID()
    const raw = await new Promise<unknown>((resolve, reject) => {
      const timer = window.setTimeout(
        () =>
          this.fail(
            new HostError(
              'O Core não respondeu dentro do prazo.',
              'TIMEOUT',
            ),
          ),
        timeout,
      )
      this.pending = { id, resolve, reject, timer }
      try {
        this.port.postMessage({
          protocolVersion: 1,
          requestId: id,
          action,
          payload,
          sessionId: this.sessionId,
          timestamp: new Date().toISOString(),
        })
      } catch {
        this.fail(new HostError('Falha de comunicação.', 'DISCONNECTED'))
      }
    })
    const parsed = schema.safeParse(raw)
    if (!parsed.success)
      throw new HostError('O componente respondeu em formato incompatível. Atualize o Core.', 'VERSION')
    return parsed.data
  }
  async version() {
    const v = await this.call(
      'getVersion',
      {},
      z.object({ version: z.string(), protocolVersion: z.literal(1) }),
      15000,
    )
    if (v.version !== core.version)
      throw new HostError(desktop ? 'Repare a instalação do Magnum Sign Desktop.' : 'Esta extensão requer o Core ' + core.version + ' da Chrome Web Store.', 'VERSION')
    return v.version
  }
  list() {
    return this.call('listCertificates', {}, z.array(certificate))
  }
  check(id: string, online: boolean) {
    return this.call('validateCertificate', { id, online }, certificate)
  }
  async send(file: LocalFile, progress: (n: number) => void) {
    const sha256 = await digest(file.bytes)
    const { sessionId, chunkBytes } = await this.call(
      'createSigningSession',
      { name: file.name, size: file.bytes.length, sha256 },
      z.object({ sessionId: z.string().uuid(), chunkBytes: z.literal(393216) }),
    )
    this.sessionId = sessionId
    this.step = chunkBytes
    for (let at = 0; at < file.bytes.length; at += chunkBytes) {
      const block = file.bytes.subarray(at, at + chunkBytes)
      const ack = await this.call(
        'appendDocumentChunk',
        { index: at / chunkBytes, base64: block.toBase64() },
        z.object({ received: z.literal(at + block.length) }),
      )
      progress(ack.received / file.bytes.length)
    }
    return sha256
  }
  async prepare(certificateId: string, position: Position, s: Settings, hash: string) {
    const result = await this.call(
      'preparePdf',
      {
        certificateId,
        online: s.online,
        options: { ...position, stamp: s.stamp, tsaUrl: s.tsaUrl || null, basicIcp: s.basicIcp },
      },
      prepared,
      120000,
    )
    if (
      result.sha256 !== hash ||
      result.certificate.id !== certificateId ||
      !result.certificate.canSign ||
      result.info.pageCount < position.page
    )
      throw new HostError('Os dados da sessão foram alterados.', 'MISMATCH')
    return result
  }
  inspect() {
    return this.call('validatePdfSignature', {}, z.object({ reports: z.array(report) }), 120000)
  }
  async sign(binding: string) {
    await this.call(
      'signPdf',
      { binding, confirmed: true },
      z.object({ verified: z.literal(true) }),
      285000,
    )
  }
  async receive(info: Prepared, input: Uint8Array) {
    if (!this.sessionId || !this.step) throw new HostError('Não há sessão ativa.', 'SESSION')
    const details = await this.call('validatePdfSignature', {}, results)
    const bytes = new Uint8Array(details.size)
    for (let at = 0; at < bytes.length; at += this.step) {
      const index = at / this.step
      const part = await this.call(
        'readResultChunk',
        { index },
        z.object({ index: z.literal(index), base64: z.string().max((this.step * 4) / 3) }),
      )
      const block = Uint8Array.fromBase64(part.base64, { lastChunkHandling: 'strict' })
      if (block.length !== Math.min(this.step, bytes.length - at))
        throw new HostError('Fragmento incompleto.', 'SIZE')
      bytes.set(block, at)
    }
    assertRelease(input, info, details, bytes)
    if ((await digest(bytes)) !== details.sha256)
      throw new HostError('O PDF recebido não confere com o resultado verificado.', 'DIGEST')
    return { bytes, details }
  }
  async cleanup(cancel = false) {
    try {
      if (this.sessionId && !this.pending && !this.closed)
        await this.call(
          cancel ? 'cancelOperation' : 'cleanupSession',
          {},
          z.object({ cleared: z.literal(true) }),
          3000,
        )
    } finally {
      this.close()
    }
  }
}
