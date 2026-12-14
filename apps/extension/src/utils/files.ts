import type { LocalFile } from '../types'
export const LIMIT = 32 * 1024 * 1024
export function safeName(name: string) {
  const base = name
    .replace(/\.pdf$/i, '')
    .replace(/[\u0000-\u001F\u007f-\u009f\u200B-\u200F\u2028-\u202E\u2066-\u2069<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[ .]+$/, '')
    .trim()
    .slice(0, 180)
  return (!base || /^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(base) ? 'documento' : base) + '.pdf'
}
export function signedName(name: string, count = 1) {
  const base = safeName(name).slice(0, -4)
  const suffix = count > 1 && /_assinado(?:_\d+)?$/i.test(base) ? '_assinado_' + count : '_assinado'
  const stem = count > 1 ? base.replace(/_assinado(?:_\d+)?$/i, '') : base
  return (stem || 'documento').slice(0, 180 - suffix.length) + suffix + '.pdf'
}
export function validPdf(file: LocalFile) {
  if (file.bytes.length > LIMIT) throw new Error('O PDF ultrapassa o limite de 32 MB.')
  if (new TextDecoder().decode(file.bytes.slice(0, 5)) !== '%PDF-')
    throw new Error('Este arquivo não tem um cabeçalho PDF válido.')
  return { ...file, name: safeName(file.name) }
}
export async function currentPdf(): Promise<LocalFile> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const url = new URL(tab?.url || 'about:blank')
  if (url.protocol !== 'https:' || !url.pathname.toLowerCase().endsWith('.pdf'))
    throw new Error('Abra um PDF com endereço HTTPS ou selecione o arquivo manualmente.')
  const res = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > LIMIT)
    throw new Error('A aba não permite obter este PDF. Selecione o arquivo manualmente.')
  const reader = res.body.getReader(),
    parts: Uint8Array<ArrayBuffer>[] = []
  let total = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.length
    if (total > LIMIT) {
      await reader.cancel()
      throw new Error('O PDF ultrapassa o limite de 32 MB.')
    }
    parts.push(value.slice())
  }
  return validPdf({
    name: decodeURIComponent(url.pathname.split('/').pop() || 'documento.pdf'),
    bytes: new Uint8Array(await new Blob(parts).arrayBuffer()),
  })
}
export async function download(bytes: Uint8Array, name: string, saveAs: boolean) {
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/pdf' }))
  try {
    const id = await chrome.downloads.download({
      url,
      filename: safeName(name),
      saveAs,
      conflictAction: 'uniquify',
    })
    for (let tries = 0; tries < 240; tries++) {
      const [item] = await chrome.downloads.search({ id })
      if (item?.state === 'complete') return
      if (!item || item.state === 'interrupted') throw new Error('O download foi interrompido.')
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error('Consulte os downloads do Chrome para conferir se o arquivo foi salvo.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
