// O modo é escolhido na compilação. O Chrome usa somente a API Native Messaging.
export const desktop = import.meta.env.MODE === 'desktop'
export const coreVersion = () =>
  desktop ? import.meta.env.VITE_CORE_VERSION : chrome.runtime.getManifest().version

export async function readPreference(key: 'history' | 'settings'): Promise<unknown> {
  if (!desktop) return (await chrome.storage.local.get(key))[key]
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
export async function writePreference(key: 'history' | 'settings', value: unknown) {
  if (desktop) localStorage.setItem(key, JSON.stringify(value))
  else await chrome.storage.local.set({ [key]: value })
}

interface Bridge {
  postMessage(message: object): void
  addEventListener(name: 'message', listener: (ev: MessageEvent) => void): void
  removeEventListener(name: 'message', listener: (ev: MessageEvent) => void): void
}
function bridge() {
  return (chrome as unknown as { webview: Bridge }).webview
}
export interface Port {
  postMessage(message: object): void
  disconnect(): void
  onMessage: { addListener(fn: (message: unknown) => void): void }
  onDisconnect: { addListener(fn: () => void): void }
}

export function openPort(): Port {
  if (!desktop) return chrome.runtime.connectNative('com.magnum.sign')
  const web = bridge(),
    id = crypto.randomUUID()
  let message: (body: unknown) => void, lost: () => void
  const receive = (e: MessageEvent) => {
    if (e.data?.id !== id) return
    if (e.data.failed) lost()
    else message(e.data.body)
  }
  web.addEventListener('message', receive)
  return {
    postMessage: (body) => web.postMessage({ kind: 'request', id, body }),
    disconnect() {
      web.removeEventListener('message', receive)
      web.postMessage({ kind: 'close', id })
    },
    onMessage: {
      addListener(fn) {
        message = fn
      },
    },
    onDisconnect: {
      addListener(fn) {
        lost = fn
      },
    },
  }
}

// O WebView não escolhe um caminho nem fornece os bytes que serão gravados.
export function saveVerified(name: string, hash: string): Promise<void> {
  const web = bridge(),
    id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    function receive(e: MessageEvent) {
      if (e.data?.id !== id) return
      web.removeEventListener('message', receive)
      if (e.data.saved === true) resolve()
      else reject(new Error('A cópia não foi salva.'))
    }
    web.addEventListener('message', receive)
    web.postMessage({ kind: 'save', id, name, hash })
  })
}
export function discardResult() {
  if (desktop) bridge().postMessage({ kind: 'discard', id: crypto.randomUUID() })
}
