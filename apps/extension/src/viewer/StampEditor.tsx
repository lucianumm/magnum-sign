import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { PageViewport } from 'pdfjs-dist'
import type { Position } from '../types'
import { StampPreview, type PreviewProps } from './StampPreview'
import {
  MAX_STAMP_SIDE, MINIMUM, guides, localPoint, moveTo, orient, overlaps, resize, toPdf, toScreen,
  type Box, type Corner, type Point, type Size,
} from './geometry'

type EditorProps = PreviewProps & {
  view: PageViewport
  position: Position
  seals: Box[]
  locked: boolean
  onPosition: (position: Position | null) => void
}
type Gesture = { pointer: number; start: Point; box: Box; corner?: Corner }
const corners: Corner[] = ['nw', 'ne', 'se', 'sw']

export function boxStyle({ x, y, width, height }: Box) {
  return { top: y, left: x, width, height }
}

export function stampSize(position: Position, view: PageViewport): Size {
  const { width, height } = orient(position, position.rotation)
  return { width: width * view.userUnit, height: height * view.userUnit }
}

export function StampEditor({ view, position, cert, stamp, seals, locked, onPosition }: EditorProps) {
  const [live, setLive] = useState<Box | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const box = live ?? toScreen(view, position)
  const preview = overlaps(live ? toPdf(view, live) : position, seals) ? { ...stamp, opacity: 0 } : stamp
  const delta = (view.rotation - position.rotation + 360) % 360
  const oriented = orient(box, delta)
  const alignment = guides(view, box, view.scale)
  const minimum = orient({ width: MINIMUM.width * view.scale, height: MINIMUM.height * view.scale }, delta)
  const commit = (next: Box) => onPosition({ ...position, ...toPdf(view, next) })
  const point = (event: PointerEvent<HTMLDivElement>) =>
    localPoint({ x: event.clientX, y: event.clientY }, event.currentTarget.parentElement!.getBoundingClientRect(), view)
  function start(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    const corner = (event.target as HTMLElement).dataset.corner as Corner | undefined
    gesture.current = { start: point(event), box, pointer: event.pointerId, ...(corner && { corner }) }
    setLive(box)
  }
  function update(event: PointerEvent<HTMLDivElement>, done = false) {
    const drag = gesture.current
    if (!drag || event.pointerId !== drag.pointer) return
    const p = point(event)
    const d = { x: p.x - drag.start.x, y: p.y - drag.start.y }
    const next = drag.corner
      ? resize(view, drag.box, drag.corner, d, minimum, locked || event.shiftKey, MAX_STAMP_SIDE * view.scale)
      : moveTo(view, drag.box, { x: drag.box.x + d.x, y: drag.box.y + d.y })
    if (!done) { setLive(next); return }
    gesture.current = null
    setLive(null)
    commit(next)
  }
  function cancel() { gesture.current = null; setLive(null) }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { cancel(); return }
    if (['Delete', 'Backspace'].includes(event.key)) {
      event.preventDefault()
      onPosition(null)
      return
    }
    const step = view.scale * (event.shiftKey ? 10 : 1)
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
    if (!dx && !dy) return
    event.preventDefault()
    event.stopPropagation()
    const seal = event.currentTarget
    commit(moveTo(view, box, { x: box.x + dx, y: box.y + dy }))
    requestAnimationFrame(() => {
      if (seal.isConnected) seal.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  return <>
    {alignment.x !== null && <span className="msv-guide msv-guide-v" style={{ left: alignment.x }} />}
    {alignment.y !== null && <span className="msv-guide msv-guide-h" style={{ top: alignment.y }} />}
    <div className={'msv-seal' + (live ? ' is-moving' : '')} role="group" tabIndex={0}
      aria-label="Posição da assinatura. Use as setas para mover ou Delete para remover."
      style={boxStyle(box)} onPointerDown={start} onPointerMove={event => update(event)}
      onPointerUp={event => update(event, true)} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={key} onClick={event => event.stopPropagation()}>
      <div className="msv-art" style={{
        width: oriented.width, height: oriented.height, transform: 'translate(-50%,-50%) rotate(' + delta + 'deg)',
      }}><StampPreview cert={cert} stamp={preview} {...oriented} /></div>
      {corners.map(corner => <span key={corner} className={'msv-grip ' + corner} data-corner={corner} aria-hidden="true" />)}
      {live && <output className="msv-dimensions">{Math.round(oriented.width / view.scale)} × {Math.round(oriented.height / view.scale)} pt</output>}
    </div>
  </>
}
