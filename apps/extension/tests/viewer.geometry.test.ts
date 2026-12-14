import { describe, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { arrange, checkedPage, CSS_PER_PT, reanchor, pageAt } from '../src/viewer/layout'
import { findOnPage, folded } from '../src/viewer/textSearch'
import {
  MINIMUM, guides, localPoint, moveTo, orient, place, resize, toPdf, toScreen,
  type Box, type Corner,
} from '../src/viewer/geometry'

// A valid in-memory PDF with displaced origins, an inherited MediaBox,
// a cropped viewport and a non-default UserUnit. No browser or network.
function pdfBytes(rotation: number, userUnit: number) {
  const stream = 'BT /F1 12 Tf 24 790 Td (Assinatura digital) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] /MediaBox [-230 -130 640 880] >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /CropBox [-20 30 580 830] /Rotate ' +
       rotation + ' /UserUnit ' + userUnit + ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ]
  let source = '%PDF-1.7\n'
  const table = ['0000000000 65535 f ']
  objects.forEach((obj, i) => {
    table.push(('' + source.length).padStart(10,'0') + ' 00000 n ')
    source += (i+1) + ' 0 obj\n' + obj + '\nendobj\n'
  })
  const offset = source.length
  source += 'xref\n0 6\n' + table.join('\n') + '\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n'
  return new TextEncoder().encode(source)
}

function expectBox(actual: Box, expected: Box) {
  for (const dim of ['x','y','width','height'] as const) expect(actual[dim]).toBeCloseTo(expected[dim], 7)
}

describe('Mapeamento PDF.js / tela', () => {
  it.each([0, 90, 180, 270])('posiciona com /Rotate %i, zoom, CropBox e UserUnit', async rotation => {
    const task = getDocument({ data: pdfBytes(rotation, 2), verbosity: 0, stopAtErrors: true })
    try {
      const page = await (await task.promise).getPage(1)
      expect(page.view).toEqual([-20,30,580,830])
      expect(page.userUnit).toBe(2)
      expect(page.rotate).toBe(rotation)
      const native = { x: 75, y: 207, width: 180, height: 54 }
      for (const scale of [0.15, 0.5, 1, 1.35, 3.28]) {
        for (const turn of [0, 90, 180, 270]) {
          const angle = (page.rotate + turn) % 360
          const view = page.getViewport({ scale, rotation: angle })
          const screen = toScreen(view, native)
          expectBox(toPdf(view, screen), native)
          // Independent anchors catch a correct round-trip around a wrong origin.
          const corner = toPdf(view, { x: 0, y: 0, width: 288 * scale, height: 90 * scale })
          const expected = [
            {x:-20, y:785, width:144, height:45},
            {x:-20, y:30, width:45, height:144},
            {x:436, y:30, width:144, height:45},
            {x:535, y:686, width:45, height:144},
          ][angle / 90]!
          expectBox(corner, expected)
          for (const dpr of [1, 1.5, 2, 3]) {
            const bounds = {
              left: -28.375, top: 35.25, width: Math.round(view.width * dpr) / dpr, height: Math.round(view.height * dpr) / dpr,
            }
            const pointer = {x: bounds.left + bounds.width * .35, y: bounds.top + bounds.height * .62}
            const local = localPoint(pointer, bounds, view)
            expect(local.x).toBeCloseTo(view.width * .35)
            expect(local.y).toBeCloseTo(view.height * .62)
          }
        }
      }
    } finally { await task.destroy() }
  })
})

describe('Limites, atalhos de posição e alças', () => {
  const page = { width: 600, height: 800 }
  const box = { x: 100, y: 150, width: 288, height: 90 }
  it.each([
    ['top-left',18,18], ['top-right',294,18], ['bottom-left',18,692], ['bottom-right',294,692],
    ['bottom-center',156,692], ['manual',156,355],
  ] as const)('posiciona em %s', (preset,x,y) => {
    expect(place(page, box, preset, 1)).toEqual({ x,y,width:288,height:90 })
  })
  it('limita movimento e clique nas bordas, sem trocar os eixos do selo', () => {
    expect(moveTo(page, box, {x:900, y:-20})).toEqual({x:312, y:0, width:288,height:90})
    expect(place(page,box,'manual',1,{x:0,y:800})).toEqual({x:0,y:710,width:288,height:90})
    expect(orient(box,270)).toEqual({width:90,height:288})
    expect(place({width:143,height:500},box,'manual',1)).toBeNull()
    expect(guides(page,{...box,x:156,y:18},1)).toEqual({x:300,y:18})
  })
  it.each<Corner>(['nw','ne','sw','se'])('mantém canto oposto e proporções na alça %s', corner => {
    for (const locked of [true,false]) {
      for (const x of [-5000,-30,0,120,5000]) for (const y of [-5000,-30,0,120,5000]) {
        const next = resize(page,box,corner,{x,y},MINIMUM,locked)
        expect(next.x).toBeGreaterThanOrEqual(-1e-8)
        expect(next.y).toBeGreaterThanOrEqual(-1e-8)
        expect(next.width).toBeGreaterThanOrEqual(MINIMUM.width - 1e-8)
        expect(next.height).toBeGreaterThanOrEqual(MINIMUM.height - 1e-8)
        expect(next.x+next.width).toBeLessThanOrEqual(page.width+1e-8)
        expect(next.y+next.height).toBeLessThanOrEqual(page.height+1e-8)
        if (locked) expect(next.width/next.height).toBeCloseTo(box.width/box.height)
        if (corner.endsWith('w')) expect(next.x+next.width).toBeCloseTo(box.x+box.width)
        else expect(next.x).toBeCloseTo(box.x)
        if (corner.startsWith('n')) expect(next.y+next.height).toBeCloseTo(box.y+box.height)
        else expect(next.y).toBeCloseTo(box.y)
      }
    }
  })
})

describe('Busca local em PDF real', () => {
  it('lê texto em fluxo, encontra termos e preserva a página original depois da busca', async () => {
    const task = getDocument({ data: pdfBytes(90, 1), verbosity: 0, stopAtErrors: true })
    try {
      const doc = await task.promise
      expect(await doc.getPermissions()).toBeNull()
      const page = await doc.getPage(1)
      const signal = new AbortController().signal
      const found = await findOnPage(page, folded('ASSINATURA DIGITAL'), signal)
      expect(found?.page).toEqual(1)
      expect(found?.box.x).toBeCloseTo(24)
      expect(found?.box.y).toBeCloseTo(790)
      expect(await findOnPage(page, folded('ausente'), signal)).toBeNull()
      expect(folded('Assinátura   Digítal')).toEqual('assinaturadigital')
      await expect(findOnPage(page, 'digital', AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    } finally { await task.destroy() }
  })
})

describe('Rolagem e tamanho das páginas', () => {
  it('mantém o selo e as quatro alças visíveis ao abrir miniaturas, girar e ampliar', async () => {
    const task = getDocument({ data: pdfBytes(0, 1), verbosity: 0 })
    try {
      const first = checkedPage(await (await task.promise).getPage(1))
      const pages = new Map([[1, first]])
      const wide = { width: 550, height: 430 }
      const compact = { width: 458, height: 430 }
      const initial = arrange(1, first, pages, wide, 'fit', 0)
      const thumb = arrange(1, first, pages, compact, 'fit', 0)
      const rotate = arrange(1, first, pages, compact, 'fit', 90)
      const zoom = arrange(1, first, pages, compact, rotate.rows[0]!.view.scale * 1.25 / CSS_PER_PT, 90)
      const seal = { page: 1, x: 274, y: 48, width: 288, height: 90 }
      let old = initial, scroll = { x: 0, y: 0 }
      for (const next of [thumb, rotate, zoom]) {
        scroll = reanchor(old, next, scroll, seal)
        const row = next.rows[0]!
        const box = toScreen(row.view, seal)
        const left = row.left + box.x - scroll.x, top = row.top + box.y - scroll.y
        expect(left).toBeGreaterThanOrEqual(11.9)
        expect(top).toBeGreaterThanOrEqual(11.9)
        expect(left + box.width).toBeLessThanOrEqual(compact.width - 11.9)
        expect(top + box.height).toBeLessThanOrEqual(compact.height - 11.9)
        old = next
      }
    } finally { await task.destroy() }
  })
  it('estima páginas ainda não lidas e localiza a última entre mil alturas', async () => {
    const task = getDocument({ data: pdfBytes(0, 1), verbosity: 0 })
    const landscape = getDocument({ data: pdfBytes(90, 2), verbosity: 0 })
    try {
      const first = checkedPage(await (await task.promise).getPage(1))
      const last = checkedPage(await (await landscape.promise).getPage(1))
      const layout = arrange(1000, first, new Map([[1,first],[1000,last]]), {width:550,height:430}, 'width', 0)
      expect(layout.rows.filter(row => row.known)).toHaveLength(2)
      expect(pageAt(layout, layout.height - 200).index).toBe(1000)
      expect(layout.rows[999]!.view.height).toBeLessThan(layout.rows[0]!.view.height)
    } finally { await Promise.all([task.destroy(),landscape.destroy()]) }
  })
})


