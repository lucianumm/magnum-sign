import { Native, HostError } from '../services/native'
import { useApp, patch, choose, type State } from '../stores/app'
import { put, checkpoint, setPending } from '../services/vault'
import { remember } from '../settings/Preferences'
import { signedName } from '../utils/files'
import type { Prepared, Results } from '../types'

let host: Native | undefined
let review: { snapshot: State; info: Prepared } | undefined
let authorizing = false
let detection: Native | undefined
export const clearError = () => patch({ error: '', code: '' })
const lost = [
  'DISCONNECTED', 'TIMEOUT', 'UNAVAILABLE', 'PROTOCOL', 'MISSING', 'VERSION',
  'FORBIDDEN', 'START_FAILED', 'EXTENSION_ID',
]

function failureState(code: string): State['link'] {
  if (code === 'MISSING') return 'missing'
  if (code === 'VERSION') return 'version'
  if (code === 'FORBIDDEN' || code === 'EXTENSION_ID') return 'forbidden'
  return 'failed'
}

export function fail(err: unknown, uncertain = false) {
  const code = err instanceof HostError ? err.code : ''
  const message = err instanceof Error ? err.message : 'Não foi possível concluir a operação.'
  if (lost.includes(code)) patch({ certs: [], version: '', link: failureState(code) })
  patch({
    error: uncertain
      ? 'Não foi possível confirmar o resultado da assinatura. Confira o documento antes de repetir.'
      : message,
    code,
    busy: '',
  })
}

export async function connect() {
  if (detection || host) return
  patch({ link: 'checking', version: '' })
  // Only restart an interrupted read. Never retry a signing session or a rejected origin.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const native = (detection = new Native())
      const version = await native.version()
      patch({ link: 'found', version })
      const certs = await native.list()
      const { selected, settings } = useApp.getState()
      const next = choose(certs, selected, settings.preferred)
      patch({ link: 'ready', certs, selected: next })
      if (selected && !next)
        patch({
          error:
            'O certificado escolhido não está mais disponível. Confira o dispositivo antes de escolher outro.',
        })
      return
    } catch (e) {
      if (attempt === 0 && e instanceof HostError && e.code === 'DISCONNECTED') continue
      patch({ certs: [], link: 'failed', version: '' })
      fail(e)
      return
    } finally {
      detection?.close()
      detection = undefined
    }
  }
}

function finish(n: Native, aborted: boolean) {
  n.onIdleDisconnect = undefined
  host = undefined
  review = undefined
  void n.cleanup(aborted).catch(() => n.close())
}

export function cancel() {
  // A user already in their provider's challenge must cancel there.
  if (authorizing) return
  if (host) finish(host, true)
  patch({ busy: '' })
}

export function unchanged(before: State, now: State) {
  return (
    !!before.file &&
    !!before.pos &&
    before.file === now.file &&
    before.pos === now.pos &&
    before.selected === now.selected &&
    before.settings === now.settings &&
    !now.uncertain &&
    !now.result &&
    now.link === 'ready' &&
    now.certs.some((c) => c.canSign && c.id === now.selected)
  )
}

export async function prepare(
  verifyOnly: boolean,
  onPrepared: (x: Prepared) => void,
  onInspect: (r: Results['reports']) => void,
  onDisconnect?: () => void,
) {
  const snapshot = useApp.getState()
  const { file, pos, selected, settings, busy } = snapshot
  if (!file || host || detection || busy || (!verifyOnly && !unchanged(snapshot, snapshot))) return
  clearError()
  let n: Native
  try {
    n = host = new Native()
  } catch (error) {
    fail(error)
    return
  }
  const progress = (busy: string) => {
    if (host === n) patch({ busy })
  }
  try {
    progress('Iniciando sessão local…')
    await n.version()
    if (!verifyOnly) await checkpoint(snapshot)
    if (host !== n) return
    const hash = await n.send(file, (p) =>
      progress('Transferindo para o Core · ' + Math.round(p * 100) + '%'),
    )
    if (verifyOnly) {
      progress('Conferindo as assinaturas do PDF…')
      const r = await n.inspect()
      if (host === n) {
        finish(n, false)
        patch({ busy: '' })
        onInspect(r.reports)
      }
    } else {
      progress('Validando certificado e permissões do PDF…')
      const info = await n.prepare(selected, pos!, settings, hash)
      if (host !== n) return
      if (!unchanged(snapshot, useApp.getState()))
        throw new Error('Os dados mudaram. Revise a operação novamente.')
      review = { info, snapshot }
      n.onIdleDisconnect = (error) => {
        if (host !== n) return
        finish(n, true)
        onDisconnect?.()
        fail(error)
      }
      progress('')
      onPrepared(info)
    }
  } catch (e) {
    if (host === n) {
      cancel()
      fail(e)
    }
  }
}

export async function approve(info: Prepared) {
  const n = host
  if (!n || authorizing || !review) return false
  const { file, settings } = review.snapshot
  if (!file || review.info !== info || !unchanged(review.snapshot, useApp.getState())) {
    cancel()
    fail(new Error('A solicitação de assinatura mudou. Confira o documento e revise novamente.'))
    return false
  }
  n.onIdleDisconnect = undefined
  authorizing = true
  patch({ busy: 'Confirme no Windows. Se solicitado, autentique-se no dispositivo.' })
  let submitted = false,
    signed = false
  try {
    await setPending(true)
    submitted = true
    await n.sign(info.binding)
    signed = true
    patch({ busy: 'Conferindo assinaturas e integridade do arquivo…' })
    const { bytes, details } = await n.receive(info, file.bytes)
    const output = { name: signedName(file.name, details.reports.length), bytes }
    try {
      await put(output, info.certificate.id, null, details)
    } catch {
      patch({
        error:
          'O PDF está disponível nesta janela. Salve-o antes de fechar, pois a sessão temporária não foi atualizada.',
      })
    }
    if (settings.history) {
      try {
        await remember(output.name, details)
      } catch {
        patch({
          error: 'Não foi possível salvar o registro no histórico local. Salve o PDF antes de fechar.',
        })
      }
    }
    patch({ file: output, pos: null, result: details, busy: '', uncertain: false })
    return true
  } catch (e) {
    // A verified signature may exist even if the download or response failed.
    // Never treat such an error as evidence that the key was not used.
    const uncertain =
      signed ||
      (submitted &&
        (!(e instanceof HostError) ||
          lost.includes(e.code) ||
          ['INTEGRITY', 'DIGEST', 'SIZE', 'RESPONSE_SIZE', 'PROVIDER_TIMEOUT'].includes(e.code)))
    if (submitted && !uncertain) await setPending(false).catch(() => {})
    patch({ uncertain })
    fail(e, uncertain)
    return false
  } finally {
    authorizing = false
    finish(n, false)
  }
}
