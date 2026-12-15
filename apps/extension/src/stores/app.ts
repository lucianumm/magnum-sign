import { create } from 'zustand'
import { readPreference } from '../services/platform'
import {
  defaultView,
  initial,
  settings,
  type Certificate,
  type LocalFile,
  type Position,
  type Results,
  type Settings,
  type ViewState,
} from '../types'
export type State = {
  link: 'checking' | 'missing' | 'forbidden' | 'found' | 'failed' | 'version' | 'ready'
  version: string
  certs: Certificate[]
  selected: string
  settings: Settings
  file: LocalFile | null
  pos: Position | null
  view: ViewState
  result?: Results
  error: string
  code: string
  busy: string
  uncertain: boolean
}
export const useApp = create<State>(() => ({
  link: 'checking',
  version: '',
  certs: [],
  selected: '',
  settings: initial,
  file: null,
  pos: null,
  view: defaultView,
  error: '',
  code: '',
  busy: '',
  uncertain: false,
}))
export const patch = useApp.setState
export async function loadSettings() {
  const parsed = settings.safeParse(await readPreference('settings'))
  if (parsed.success) patch({ settings: parsed.data })
}
export function choose(certs: Certificate[], selection: string, preferred: string) {
  // A refreshed list must never substitute a different key for an explicit choice.
  if (selection) return certs.some((c) => c.id === selection) ? selection : ''
  const usable = certs.filter((c) => c.canSign)
  return (
    usable.find((c) => c.id === preferred)?.id ||
    (usable.length === 1 ? usable[0].id : certs.length === 1 ? certs[0].id : '')
  )
}
