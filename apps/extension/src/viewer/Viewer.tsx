import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type MouseEvent,
} from 'react'
import { FileWarning, LoaderCircle } from 'lucide-react'
import type { PDFPageProxy } from 'pdfjs-dist'
import type { Certificate, Position, Stamp, ViewState } from '../types'
import {
  clamp, localPoint, MAX_STAMP_SIDE, MINIMUM, moveTo, orient, overlaps, place, toPdf, toScreen,
  type Box, type Point, type Size,
} from './geometry'
import {
  Bitmap, usePages, usePdf, useScrollBox, useSignatureBoxes,
  type Failure, type OpenPdf,
} from './pdf'
import { CSS_PER_PT, arrange, pageAt, reanchor, viewportFor, type Layout, type Row, type Zoom } from './layout'
import { StampEditor, boxStyle, stampSize } from './StampEditor'
import { SearchBox, type Hit } from './Search'
import { PlacementPanel, Toolbar } from './Controls'
import './viewer.css'

type ViewerProps = {
  bytes: Uint8Array; position: Position | null; onPosition: (p: Position | null) => void
  stamp: Stamp; cert: Certificate | null; onError: Failure; onReady?: (ready: boolean) => void
  defaults: Size & { preset: string }; readOnly?: boolean
  initialView?: ViewState; onView?: (next: ViewState) => void
}
export function Viewer(props: ViewerProps) {
  const { pdf, fail, failure } = usePdf(props.bytes, !!props.readOnly, props.onError)
  const ready = useRef(props.onReady)
  useLayoutEffect(() => { ready.current = props.onReady }, [props.onReady])
  useLayoutEffect(() => {
    ready.current?.(false)
    return () => ready.current?.(false)
  }, [props.bytes, props.readOnly, failure])
  if (failure) return <div className="msv-wait" role="alert"><FileWarning />{failure}</div>
  if (!pdf) return <div className="msv-wait" role="status"><LoaderCircle />Carregando PDF…</div>
  return <Editor {...props} pdf={pdf} fail={fail} />
}

type Jump = { page: number; box?: Box; preset?: string; size?: Size }
type Props = ViewerProps & { pdf: OpenPdf; fail: Failure }
function Editor({ pdf, position, onPosition, cert, stamp, defaults, readOnly, fail, onReady, initialView, onView }: Props) {
  const { first, doc } = pdf
  const count = doc.numPages
  const { pages, load } = usePages(pdf, fail)
  const { element, box: { width, height, left, top, dpr }, measure } = useScrollBox()
  // Keep viewport rotation independent of position.rotation, which describes
  // how the field was oriented when placed, even if the view rotates later.
  const [zoom, setZoom] = useState<Zoom>(initialView?.zoom ?? 'width')
  const [turn, setTurn] = useState(initialView?.turn ?? 0)
  useLayoutEffect(() => { onView?.({ turn, zoom }) }, [turn, zoom, onView])
  const [thumbs, setThumbs] = useState(false)
  const [search, setSearch] = useState(false)
  const [hit, setHit] = useState<Hit | null>(null)
  const [locked, setLocked] = useState(true)
  const [preset, setPreset] = useState(position ? 'manual' : defaults.preset)
  const [preference, setPreference] = useState<Size>(defaults)
  useEffect(() => {
    if (!position) {
      setPreference(defaults)
      setPreset(defaults.preset)
    }
  }, [defaults.width, defaults.height, defaults.preset])
  const [notice, setNotice] = useState('')
  const [jump, setJump] = useState<Jump | null>(() =>
    position && position.page <= count ? { page: position.page, box: position } : { page: 1 })
  const layout = useMemo(() => arrange(count, first, pages, { width, height }, zoom, turn),
    [count, first, pages, width, height, zoom, turn])
  const previous = useRef<Layout | null>(null)
  const focusStamp = useRef(false)
  const active = pageAt(layout, top + height / 2)
  const activeSeals = useSignatureBoxes(readOnly ? undefined : pages.get(active.index))
  const elsewhere = position && position.page !== active.index
  const otherSeals = useSignatureBoxes(elsewhere ? pages.get(position.page) : undefined)
  const seals = elsewhere ? otherSeals : activeSeals
  const onSeal = position && seals && overlaps(position, seals)
  // A thumbnail never marks a page as inspected. Keep only page numbers
  // after scrolling, so returning to a previously rendered page is inexpensive.
  const [inspected, setInspected] = useState(() => new Set<number>())
  const rendered = useCallback((index: number) => {
    setInspected(prior => prior.has(index) ? prior : new Set(prior).add(index))
  }, [])
  const isReady = !jump && inspected.has(position?.page ?? active.index) && (!position || !!seals)
  useLayoutEffect(() => { onReady?.(isReady) }, [onReady, isReady])
  const selected = position ? layout.rows[position.page - 1] : undefined
  const size = position && selected && pages.has(position.page) ? stampSize(position, selected.view) : preference
  // Keep off-screen pages as layout measurements only. This limits active
  // canvases, even for a thousand-page document or a high-density monitor.
  const visible = useMemo(() => layout.rows.filter(row =>
    row.top + row.view.height >= top - 160 && row.top < top + height + 160), [layout, top, height])
  useEffect(() => {
    if (!width || !height) return
    for (const row of visible) void load(row.index)
    if (jump) void load(jump.page)
  }, [visible, width, height, jump, load])

  // Maintain the PDF point under the center as zoom, page dimensions or
  // rotation change. Explicit jumps take priority over scroll anchoring.
  useLayoutEffect(() => {
    const container = element.current
    if (!container || !width || !height) return
    const old = previous.current
    previous.current = layout
    if (jump) {
      const row = layout.rows[jump.page - 1]
      if (!row || !pages.has(jump.page)) return
      let target = jump.box ? toScreen(row.view, jump.box) : null
      if (jump.preset && jump.size) {
        target = place(row.view, jump.size, jump.preset, row.view.scale)
        if (target) {
          setPreset(jump.preset)
          setNotice('')
          onPosition({ page: row.index, ...toPdf(row.view, target), rotation: row.view.rotation })
        } else setNotice('A página é pequena demais para o tamanho mínimo do selo.')
      }
      container.scrollTop = target ? row.top + target.y + target.height / 2 - height / 2 : row.top - Math.max(14, (height - row.view.height) / 2)
      container.scrollLeft = target ? row.left + target.x + target.width / 2 - width / 2 : row.left - 16
      setJump(null)
      measure()
    } else if (old && old !== layout) {
      const next = reanchor(old, layout, { x: left, y: top }, position)
      container.scrollLeft = next.x
      container.scrollTop = next.y
      measure()
    }
  }, [element, width, height, left, top, layout, jump, pages, measure, onPosition, position])

  useLayoutEffect(() => {
    if (jump || !focusStamp.current || !position) return
    focusStamp.current = false
    element.current?.querySelector<HTMLElement>('.msv-seal')?.focus({ preventScroll: true })
  }, [jump, position, element])

  function go(page: number) { setJump({ page: clamp(page, 1, count) }) }
  function choose(page: number, preset: string) {
    focusStamp.current = true
    if (preset.startsWith('seal-')) {
      const previous = activeSeals?.[Number(preset.slice(5))]
      if (!previous || page !== active.index) return
      const view = active.view
      const anchor = toScreen(view, previous)
      const box = place(view, size, 'manual', view.scale,
        { x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2 })
      if (!box) { setNotice('Página pequena demais para o selo.'); return }
      const next = { page, ...toPdf(view, box), rotation: view.rotation }
      modify(next)
      setJump({ page, box: next })
      return
    }
    setJump({ page, preset, size })
  }
  function modify(next: Position | null) {
    setPreset(next ? 'manual' : defaults.preset)
    setNotice('')
    onPosition(next)
  }
  function clickPage(row: Row, event: MouseEvent<HTMLElement>) {
    if (readOnly || !position || !pages.has(row.index)) return
    const center = localPoint({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(), row.view)
    const same = position.page === row.index
    const oriented = orient(size, same ? row.view.rotation - position.rotation : 0)
    const box = same ? moveTo(row.view, { width: oriented.width * row.view.scale, height: oriented.height * row.view.scale },
      { x: center.x - oriented.width * row.view.scale / 2, y: center.y - oriented.height * row.view.scale / 2 })
      : place(row.view, size, 'manual', row.view.scale, center)
    if (!box) { setNotice('Página pequena demais para o selo.'); return }
    focusStamp.current = true
    modify({ page: row.index, ...toPdf(row.view, box), rotation: same ? position.rotation : row.view.rotation })
  }
  function change(key: keyof Size, value: number) {
    const page = selected ?? active
    const view = page.view
    const angle = view.rotation - (position?.rotation ?? view.rotation)
    const maximum = orient({ width: Math.min(MAX_STAMP_SIDE, view.width / view.scale), height: Math.min(MAX_STAMP_SIDE, view.height / view.scale) }, angle)
    const factor = clamp(value / size[key], Math.max(MINIMUM.width / size.width, MINIMUM.height / size.height),
      Math.min(maximum.width / size.width, maximum.height / size.height))
    const next = locked ? { width: size.width * factor, height: size.height * factor } : { ...size, [key]: value }
    next.width = clamp(next.width, MINIMUM.width, maximum.width)
    next.height = clamp(next.height, MINIMUM.height, maximum.height)
    if (!position || !selected) { setPreference(next); return }
    const box = toScreen(view, position)
    const center: Point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const sized = orient({ width: next.width * view.scale, height: next.height * view.scale }, angle)
    const resized = {
      ...sized, x: clamp(center.x - sized.width / 2, 0, view.width - sized.width),
      y: clamp(center.y - sized.height / 2, 0, view.height - sized.height),
    }
    modify({ ...position, ...toPdf(view, resized) })
  }
  function toggleSearch() { setHit(null); setSearch(!search) }
  return <section className="msv-root" aria-label="Visualizador de PDF">
    <Toolbar thumbs={thumbs} toggleThumbs={() => setThumbs(!thumbs)} count={count} current={active.index}
      go={go} zoom={zoom} setZoom={setZoom} scale={active.view.scale / CSS_PER_PT}
      rotate={() => setTurn((turn + 90) % 360)} search={search} toggleSearch={toggleSearch} />
    {search && <SearchBox doc={doc} current={active.index} onClose={toggleSearch} onHit={found => {
      setHit(found)
      if (found) setJump(found)
    }} />}
    <div className="msv-main">
      {thumbs && <Thumbnails current={active.index} count={count} turn={turn} go={go}
        fail={fail} pages={pages} load={load} />}
      <div className="msv-scroll" role="region" aria-label="Páginas do PDF" tabIndex={0} ref={element}>
        <div className="msv-stack" style={{ width: layout.width, height: layout.height }}>
          {visible.map(row => {
            const page = pages.get(row.index)
            return <article key={row.index} data-page={row.index} aria-label={'Página ' + row.index}
              className={'msv-page' + (position && !readOnly ? ' can-place' : '')}
              style={{ top: row.top, left: row.left, width: row.view.width, height: row.view.height }}
              onClick={event => clickPage(row, event)}>
              {page && <Bitmap view={row.view} page={page} dpr={dpr} fail={fail} rendered={rendered} />}
              {page && hit?.page === row.index && <span className="msv-match" style={boxStyle(toScreen(row.view, hit.box))} />}
              {page && !readOnly && position?.page === row.index &&
                <StampEditor key={row.view.rotation + ':' + row.view.scale} view={row.view} cert={cert} position={position}
                  stamp={stamp} seals={seals ?? []} locked={locked} onPosition={modify} />}
            </article>
          })}
        </div>
      </div>
      {!readOnly && <PlacementPanel current={active.index} count={count} position={position} size={size}
        preset={preset} sealCount={activeSeals?.length ?? 0} locked={locked} lock={() => setLocked(!locked)}
        notice={notice || (onSeal ? 'Fundo transparente sobre outro selo. Se os nomes se cruzarem, arraste o novo selo ou use as setas.' : '')}
        model={stamp.model} remove={() => modify(null)} change={change} choose={choose}
        focus={() => { if (position) { focusStamp.current = true; setJump({ page: position.page, box: position }) } }} />}
    </div>
  </section>
}

type ThumbnailsProps = ReturnType<typeof usePages> & {
  current: number; count: number; turn: number; go: (page: number) => void; fail: Failure
}
const ITEM = 110
function Thumbnails({ current, count, turn, go, fail, pages, load }: ThumbnailsProps) {
  const { element, box, measure } = useScrollBox()
  const start = Math.max(1, Math.floor(box.top / ITEM))
  const end = Math.min(count, Math.ceil((box.top + box.height) / ITEM) + 1)
  useEffect(() => { for (let index = start; index <= end; index++) void load(index) }, [start, end, load])
  useLayoutEffect(() => {
    const el = element.current
    if (!el) return
    const y = (current - 1) * ITEM
    if (y < el.scrollTop || y + ITEM > el.scrollTop + el.clientHeight) {
      el.scrollTop = y - (el.clientHeight - ITEM) / 2
      measure()
    }
  }, [element, current, measure])
  return <div ref={element} role="navigation" aria-label="Miniaturas" className="msv-thumbs">
    <div style={{ height: ITEM * count, position: 'relative' }}>
      {Array.from({ length: end - start + 1 }, (_, i) => start + i).map(index =>
        <button type="button" key={index} title={'Ir à página ' + index} aria-current={current === index ? 'page' : undefined}
          style={{ top: (index - 1) * ITEM, height: ITEM }} onClick={() => go(index)}>
          <Thumbnail page={pages.get(index)} turn={turn} fail={fail} dpr={box.dpr} />
          <span>{index}</span>
        </button>)}
    </div>
  </div>
}
function Thumbnail({ page, turn, dpr, fail }: { page?: PDFPageProxy; turn: number; dpr: number; fail: Failure }) {
  const view = useMemo(() => page && viewportFor(page, { width: 92, height: 106 }, 'fit', turn), [page, turn])
  return page && view
    ? <span className="msv-thumb" style={{ width: view.width, height: view.height }}>
        <Bitmap page={page} view={view} fail={fail} thumbnail dpr={dpr} />
      </span>
    : <span className="msv-thumb" style={{ width: 54, height: 74 }} />
}

