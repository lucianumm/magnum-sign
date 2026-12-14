import type { PDFPageProxy } from 'pdfjs-dist'
import type { Box } from './geometry'

export type Hit = { page: number; box: Box }
type TextChunk = Awaited<ReturnType<PDFPageProxy['getTextContent']>>
export const folded = (value: string) => value.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLocaleLowerCase('pt-BR')

// Keep only the suffix needed across PDF text operators. Never retain the
// document's extracted text or create a searchable local copy.
export async function findOnPage(page: PDFPageProxy, needle: string, signal: AbortSignal): Promise<Hit | null> {
  if (!needle) return null
  signal.throwIfAborted()
  const reader = (page.streamTextContent() as ReadableStream<TextChunk>).getReader()
  const cancel = () => { void reader.cancel(new Error('Busca encerrada')).catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  let prefix = '', chars = 0
  try {
    while (true) {
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done) return null
      for (const item of chunk.value.items) {
        if (!('str' in item)) continue
        chars += item.str.length + 1
        if (chars > 1_000_000) throw new Error('Página com excesso de texto')
        const text = prefix + folded(item.str)
        if (text.includes(needle)) {
          const [a,b,,,x,y] = item.transform as [number,number,number,number,number,number]
          const span = Math.max(1, Math.hypot(a,b))
          const w = Math.max(1, item.width), h = Math.max(4, item.height)
          const dx = (a * w - b * h) / span, dy = (b * w + a * h) / span
          if (![x,y,dx,dy].every(Number.isFinite)) continue
          return {
            page: page.pageNumber,
            box: { x: Math.min(x, x + dx), y: Math.min(y, y + dy), width: Math.max(Math.abs(dx), 1), height: Math.max(Math.abs(dy), 1) },
          }
        }
        prefix = needle.length > 1 ? text.slice(1 - needle.length) : ''
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

