import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import { clamp, toScreen, type Box, type Point, type Size } from './geometry'

export type Zoom = 'fit' | 'width' | number
export const CSS_PER_PT = 96 / 72
export const MAX_SIDE = 8192

export function checkedPage(page: PDFPageProxy): PDFPageProxy {
  const v = page.getViewport({ scale: 1 })
  const valid = [v.width, v.height, page.userUnit].every(n => Number.isFinite(n) && n > 0 && n <= 144000)
  if (!valid || !page.view.every(Number.isFinite) || Math.max(v.width / v.height, v.height / v.width) > 100)
    throw new Error('Dimensões não suportadas')
  return page
}

export function viewportFor(page: PDFPageProxy, bounds: Size, zoom: Zoom, turn: number) {
  const native = page.getViewport({ rotation: (page.rotate + turn + 360) % 360, scale: 1 })
  const byWidth = Math.max(32, bounds.width - 32) / native.width
  const byHeight = Math.max(32, bounds.height - 28) / native.height
  const target = zoom === 'fit' ? Math.min(byWidth, byHeight) : zoom === 'width' ? byWidth : zoom * CSS_PER_PT
  const maxScale = Math.min(8, MAX_SIDE / native.width, MAX_SIDE / native.height)
  return native.clone({ scale: clamp(target, 0, maxScale) })
}

export type Row = { index: number; known: boolean; top: number; left: number; view: PageViewport }
export type Layout = { width: number; height: number; rows: Row[]; viewport: Size }
export function arrange(count: number, first: PDFPageProxy, pages: Map<number, PDFPageProxy>, bounds: Size, zoom: Zoom, turn: number): Layout {
  const estimated = viewportFor(first, bounds, zoom, turn)
  const rows: Row[] = []
  let width = bounds.width, y = Math.max(14, (bounds.height - estimated.height) / 2)
  for (let index = 1; index <= count; index++) {
    const page = pages.get(index)
    const view = page ? viewportFor(page, bounds, zoom, turn) : estimated
    rows.push({ index, known: !!page, top: y, left: 0, view })
    width = Math.max(width, view.width + 32)
    y += view.height + 14
  }
  for (const row of rows) row.left = (width - row.view.width) / 2
  return { viewport: bounds, width, height: y + Math.max(0, (bounds.height - rows[count-1]!.view.height) / 2 - 14), rows }
}

export function pageAt(layout: Layout, center: number) {
  return layout.rows.find(row => row.top + row.view.height + 7 > center) ?? layout.rows.at(-1)!
}

// Keep the document center stable without clipping an already visible seal
// when zooming or rotating. These corrections change scroll offsets only.
export function reanchor(old: Layout, next: Layout, scroll: Point, position?: (Box & {page:number}) | null) {
  const x = scroll.x + old.viewport.width / 2, y = scroll.y + old.viewport.height / 2
  const before = pageAt(old, y), after = next.rows[before.index - 1]!
  const [px, py] = before.view.convertToPdfPoint(x - before.left, y - before.top)
  const [sx, sy] = !before.known && after.known
    ? [(x - before.left) / before.view.width * after.view.width, (y - before.top) / before.view.height * after.view.height]
    : after.view.convertToViewportPoint(px, py)
  const { width, height } = next.viewport
  let left = after.left + sx - width / 2, top = after.top + sy - height / 2
  if (position?.page === after.index && before.known && (before.view.rotation !== after.view.rotation ||
      before.view.scale !== after.view.scale || old.viewport.width !== width || old.viewport.height !== height)) {
    const previous = toScreen(before.view, position)
    const cx = before.left + previous.x + previous.width / 2 - scroll.x
    const cy = before.top + previous.y + previous.height / 2 - scroll.y
    if (cx >= 0 && cx <= old.viewport.width && cy >= 0 && cy <= old.viewport.height) {
      const seal = toScreen(after.view, position)
      const reveal = (offset: number, start: number, length: number, available: number) =>
        length + 24 <= available ? clamp(offset, start + length + 12 - available, start - 12) : offset
      left = reveal(left, after.left + seal.x, seal.width, width)
      top = reveal(top, after.top + seal.y, seal.height, height)
    }
  }
  return {
    x: clamp(left, 0, Math.max(0, next.width - width)),
    y: clamp(top, 0, Math.max(0, next.height - height)),
  }
}


