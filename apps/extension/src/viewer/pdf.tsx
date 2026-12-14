import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  getDocument, GlobalWorkerOptions, PasswordException,
  type PDFDocumentProxy, type PDFDocumentLoadingTask, type PDFPageProxy, type PageViewport, type RenderTask,
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { checkedPage, MAX_SIDE } from './layout'
import type { Box } from './geometry'

GlobalWorkerOptions.workerSrc = workerUrl

export type OpenPdf = { doc: PDFDocumentProxy; first: PDFPageProxy }
export type Failure = (message: string) => void

// Os campos de assinatura do PDF.js não expõem o valor criptográfico. Use apenas a
// aparência para posicionar o selo. A verificação das assinaturas cabe ao Core.
export function useSignatureBoxes(page?: PDFPageProxy) {
  const [loaded, setLoaded] = useState<{ page: PDFPageProxy; boxes: Box[] }>()
  useEffect(() => {
    if (!page) return
    let live = true
    void page.getAnnotations({ intent: 'display' }).then(items => {
      if (!live) return
      const boxes: Box[] = []
      for (const item of items) {
        if (item.fieldType !== 'Sig' || !item.hasAppearance || !Array.isArray(item.rect) ||
            item.rect.length !== 4 || !item.rect.every(Number.isFinite)) continue
        const [x0, y0, x1, y1] = item.rect
        if (x0 === x1 || y0 === y1) continue
        boxes.push({ x: Math.min(x0, x1), y: Math.min(y0, y1),
          width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) })
      }
      setLoaded({ page, boxes })
    }).catch(() => { if (live) setLoaded({ page, boxes: [] }) })
    return () => { live = false }
  }, [page])
  return loaded && loaded.page === page ? loaded.boxes : undefined
}
const PAGE_LIMIT = 1000
const MAX_CANVAS_PIXELS = 8_000_000
export function usePdf(bytes: Uint8Array, readOnly: boolean, onError: Failure) {
  const [pdf, setPdf] = useState<OpenPdf | null>(null)
  const [failure, setFailure] = useState('')
  const callback = useRef(onError)
  const reported = useRef(false)
  const reader = useRef<PDFDocumentLoadingTask | null>(null)
  useLayoutEffect(() => { callback.current = onError }, [onError])
  const fail = useCallback((message: string) => {
    if (reported.current) return
    reported.current = true
    const task = reader.current
    reader.current = null
    if (task) void task.destroy().catch(() => {})
    setFailure(message)
    callback.current(message)
  }, [])
  useEffect(() => {
    reported.current = false
    setFailure('')
    setPdf(null)
    // The output may be larger than the input after the incremental revision.
    if (!bytes.length || bytes.byteLength > (readOnly ? 40 : 32) * 1024 ** 2) {
      fail('Arquivo vazio ou acima do limite permitido.')
      return
    }
    let active = true
    const resource = (path: string) => new URL('/pdfjs/' + path + '/', window.location.href).href
    // PDF.js transfers this buffer to the worker. Never detach the signing input.
    let task: PDFDocumentLoadingTask
    try { task = getDocument({
      data: new Uint8Array(bytes),
      cMapUrl: resource('cmaps'), standardFontDataUrl: resource('standard_fonts'),
      wasmUrl: resource('wasm'), iccUrl: resource('iccs'), useWorkerFetch: true,
      enableXfa: false, stopAtErrors: true, verbosity: 0,
      maxImageSize: 24_000_000, canvasMaxAreaInBytes: 48 * 1024 ** 2,
    }) } catch {
      fail('Não foi possível iniciar o leitor local de PDF. Verifique a instalação do Magnum Sign.')
      return
    }
    reader.current = task
    const timer = window.setTimeout(() => {
      if (active) {
        fail('Tempo de leitura do PDF excedido. Verifique o arquivo.')
      }
    }, 30000)
    void task.promise.then(async doc => {
      if (!active) return
      if (!doc.numPages || doc.numPages > PAGE_LIMIT) {
        fail('O documento precisa ter de 1 a 1.000 páginas.')
        return
      }
      if (await doc.getPermissions() !== null) {
        if (active) fail('PDF protegido. Selecione uma versão autorizada sem criptografia.')
        return
      }
      if (!active) return
      if (doc.isPureXfa) {
        fail('Este formulário XFA não pode ser exibido com segurança.')
        return
      }
      const first = checkedPage(await doc.getPage(1))
      if (active) setPdf({ doc, first })
    }).catch(error => {
      if (active) fail(error instanceof PasswordException
        ? 'PDF protegido por senha. Selecione um documento sem criptografia.'
        : 'PDF inválido ou incompatível. Não foi possível exibir o documento.')
    }).finally(() => window.clearTimeout(timer))
    return () => {
      active = false
      window.clearTimeout(timer)
      if (reader.current === task) {
        reader.current = null
        void task.destroy().catch(() => {})
      }
    }
  }, [bytes, readOnly, fail])
  return { pdf, failure, fail }
}

/** Only fetch metadata for visible pages and explicit jumps. A page proxy can
 * remain indexed after its canvases and decoded image resources are released. */
export function usePages({ first, doc }: OpenPdf, fail: Failure) {
  const [pages, setPages] = useState(() => new Map([[1, first]]))
  const pending = useRef(new Map<number, Promise<PDFPageProxy | undefined>>())
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const load = useCallback(async (index: number) => {
    if (pages.has(index)) return pages.get(index)
    const current = pending.current
    if (current.has(index)) return current.get(index)
    const timer = window.setTimeout(() => {
      if (active.current) fail('Tempo de leitura excedido na página ' + index + '.')
    }, 30000)
    const request = doc.getPage(index).then(checkedPage).then(page => {
      if (!active.current) return
      setPages(existing => new Map(existing).set(index, page))
      return page
    }).catch(() => {
      if (active.current) fail('Não foi possível ler a página ' + index + '. Verifique a integridade e as dimensões do PDF.')
      return undefined
    }).finally(() => { window.clearTimeout(timer); current.delete(index) })
    current.set(index, request)
    return request
  }, [doc, pages, fail])
  return { pages, load }
}

export function useScrollBox() {
  const element = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0, left: 0, top: 0, dpr: 1 })
  const measure = useCallback(() => {
    const el = element.current
    if (!el) return
    const width = el.clientWidth, height = el.clientHeight, left = el.scrollLeft, top = el.scrollTop, dpr = window.devicePixelRatio
    setBox(old => old.width === width && old.height === height && old.left === left && old.top === top && old.dpr === dpr
      ? old : { width, height, left, top, dpr })
  }, [])
  useLayoutEffect(() => {
    const el = element.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [measure])
  return { element, box, measure }
}

type BitmapProps = {
  page: PDFPageProxy; view: PageViewport; dpr: number
  fail: Failure; thumbnail?: boolean; rendered?: (page: number) => void
}
export function Bitmap({ page, view, dpr, fail, thumbnail, rendered }: BitmapProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let active = true
    setLoading(true)
    const ratio = Math.min(dpr || 1, 3, MAX_SIDE / view.width, MAX_SIDE / view.height,
      Math.sqrt(MAX_CANVAS_PIXELS / (view.width * view.height)))
    el.width = Math.max(1, Math.floor(view.width * ratio))
    el.height = Math.max(1, Math.floor(view.height * ratio))
    let render: RenderTask
    try { render = page.render({
      canvas: el, viewport: view, background: '#ffffff',
      transform: [el.width / view.width, 0, 0, el.height / view.height, 0, 0],
    }) } catch {
      fail('Não foi possível iniciar a renderização da página ' + page.pageNumber + '.')
      return
    }
    const timer = window.setTimeout(() => {
      if (active) {
        render.cancel()
        fail('Tempo de renderização excedido na página ' + page.pageNumber + '.')
      }
    }, 30000)
    void render.promise.then(() => {
      if (active) {
        setLoading(false)
        rendered?.(page.pageNumber)
      }
    }).catch(() => {
      if (active) fail('Não foi possível exibir integralmente a página ' + page.pageNumber + '. O PDF pode estar danificado ou conter imagens muito grandes.')
    }).finally(() => window.clearTimeout(timer))
    return () => {
      active = false
      window.clearTimeout(timer)
      render.cancel()
      el.width = el.height = 0
      page.cleanup()
    }
  }, [page, view.rotation, view.scale, dpr, fail, rendered])
  return <canvas ref={canvas} aria-label={thumbnail ? undefined : 'Página ' + page.pageNumber}
    aria-hidden={thumbnail} aria-busy={loading} style={{ width: '100%', height: '100%' }} />
}

