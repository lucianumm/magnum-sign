import { z } from 'zod'
import {
  defaultView,
  position,
  results,
  viewState,
  type LocalFile,
  type Position,
  type Results,
  type ViewState,
} from '../types'
import { digest } from './native'
import { desktop } from './platform'
const token = z.object({
  id: z.string().uuid(),
  key: z.string().length(64),
  iv: z.string().length(24),
  expires: z.number(),
  name: z.string(),
  selected: z.string(),
  pos: position.nullable(),
  view: viewState,
  result: results.optional(),
  uncertain: z.boolean(),
})
type Draft = z.infer<typeof token>
type Edits = { pos?: Position | null; selected?: string; view?: ViewState }
let currentId: string | undefined
const conflict = () =>
  new Error(
    'O documento desta janela não corresponde à sessão atual. Feche a janela e reabra a extensão.',
  )
// O Desktop usa uma única janela e mantém a sessão apenas em memória.
let memoryDraft: Draft | undefined, memoryBlob: ArrayBuffer | undefined, expiration: number
async function writeDraft(draft: Draft) {
  if (desktop) memoryDraft = draft
  else await chrome.storage.session.set({ draft })
}
function transfer(
  mode: 'read' | 'write' | 'clear',
  blob?: ArrayBuffer,
): Promise<ArrayBuffer | undefined> {
  if (desktop) {
    if (mode !== 'read') memoryBlob = blob
    return Promise.resolve(memoryBlob)
  }
  return new Promise((resolve, reject) => {
    const db = indexedDB.open('magnum-local', 1)
    db.onupgradeneeded = () => db.result.createObjectStore('current')
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction('current', mode === 'read' ? 'readonly' : 'readwrite'),
        s = tx.objectStore('current')
      const req = mode === 'read' ? s.get(0) : mode === 'write' ? s.put(blob, 0) : s.clear()
      tx.oncomplete = () => {
        db.result.close()
        resolve(mode === 'read' ? req.result : undefined)
      }
      tx.onabort = () => {
        db.result.close()
        reject(tx.error)
      }
    }
  })
}
const locked = <T>(fn: () => Promise<T>) => navigator.locks.request('magnum-vault', fn)
async function read() {
  if (desktop) return memoryDraft
  return token.safeParse((await chrome.storage.session.get('draft')).draft).data
}
async function erase() {
  if (desktop) memoryDraft = undefined
  else await chrome.storage.session.remove('draft')
  currentId = undefined
  await transfer('clear')
  if (desktop) clearTimeout(expiration)
  else await chrome.alarms.clear('expire')
}
export const forget = () =>
  locked(async () => {
    const draft = await read()
    if (draft && draft.id !== currentId) {
      currentId = undefined
      return
    }
    await erase()
  })
export const expire = () =>
  locked(async () => {
    if (((await read())?.expires ?? 0) <= Date.now()) await erase()
  })
async function save(
  file: LocalFile,
  selected: string,
  pos: Position | null,
  view: ViewState,
  result?: Results,
  uncertain = false,
) {
  const raw = crypto.getRandomValues(new Uint8Array(32)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt'])
  const blob = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, file.bytes.slice())
  const expires = Date.now() + 30 * 60 * 1000
  const id = crypto.randomUUID()
  await transfer('write', blob)
  const draft: Draft = {
    id,
    key: raw.toHex(),
    iv: iv.toHex(),
    name: file.name,
    selected,
    pos,
    view,
    expires,
    result,
    uncertain,
  }
  await writeDraft(draft)
  currentId = id
  if (desktop) {
    clearTimeout(expiration)
    expiration = window.setTimeout(() => void expire(), expires - Date.now() + 1)
  } else await chrome.alarms.create('expire', { when: expires })
}
export const put = (file: LocalFile, selected: string, pos: Position | null, result?: Results) =>
  locked(async () => {
    const draft = await read()
    if (draft && draft.id !== currentId) throw conflict()
    if (draft?.uncertain && !result) throw conflict()
    await save(file, selected, pos, defaultView, result)
  })
export const amend = (data: Edits) =>
  locked(async () => {
    const draft = await read()
    if (!draft || draft.expires <= Date.now() || draft.uncertain || draft.result) return
    if (draft.id !== currentId) throw conflict()
    await writeDraft({ ...draft, ...data })
  })
// Flush any selections made just before the popup loses focus. A stale
// popup must not be able to alter another window's in-progress signature.
export const checkpoint = (state: {
  file: LocalFile | null
  selected: string
  pos: Position | null
  view: ViewState
  uncertain: boolean
  result?: Results
}) =>
  locked(async () => {
    const { file, selected, pos, view, uncertain, result } = state
    if (!file) return
    const draft = await read()
    if (draft && (draft.id !== currentId || draft.uncertain !== uncertain)) throw conflict()
    if (!draft || draft.expires < Date.now() + 5 * 60 * 1000) {
      await save(file, selected, pos, view, result, uncertain)
    } else if (!result && !uncertain) {
      await writeDraft({ ...draft, selected, pos, view })
    }
  })
// Only one client can transition this draft to "awaiting an outcome".
export const setPending = (pending: boolean) =>
  locked(async () => {
    const draft = await read()
    if (
      !draft ||
      draft.id !== currentId ||
      draft.expires <= Date.now() ||
      draft.result ||
      draft.uncertain === pending
    )
      throw conflict()
    await writeDraft({ ...draft, uncertain: pending })
  })
export const recover = () =>
  locked(async () => {
    const draft = await read()
    if (!draft || draft.expires <= Date.now()) {
      await erase()
      return null
    }
    try {
      const { id, name, key, iv, selected, pos, result, uncertain, view } = draft
      const aes = await crypto.subtle.importKey('raw', Uint8Array.fromHex(key), 'AES-GCM', false, [
        'decrypt',
      ])
      const blob = await transfer('read')
      if (!blob) throw new Error()
      const bytes = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.fromHex(iv) }, aes, blob),
      )
      if (result && (result.size !== bytes.length || result.sha256 !== (await digest(bytes))))
        throw new Error()
      currentId = id
      return { file: { name, bytes }, selected, pos, result, uncertain, view }
    } catch {
      await erase()
      throw new Error('A sessão não pôde ser recuperada. Selecione o PDF novamente.')
    }
  })
