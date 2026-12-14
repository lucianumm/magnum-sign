/** All view measurements are CSS pixels. DPR affects only the canvas bitmap.
 * PDF.js applies CropBox/MediaBox origins, UserUnit and rotation in the transform. */
export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export type Box = Point & Size
export type Corner = 'nw' | 'ne' | 'se' | 'sw'
export type Projection = {
  convertToPdfPoint(x: number, y: number): number[]
  convertToViewportPoint(x: number, y: number): number[]
}
export const MAX_STAMP_SIDE = 14400
export const MINIMUM = { width: 144, height: 48 }
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const quarterTurn = (angle: number) => Math.abs(angle % 180) === 90

export function orient({ width, height }: Size, rotation: number): Size {
  return quarterTurn(rotation) ? { width: height, height: width } : { width, height }
}

function bounds(a: number[], b: number[]): Box {
  return {
    x: Math.min(a[0]!, b[0]!), y: Math.min(a[1]!, b[1]!),
    width: Math.abs(a[0]! - b[0]!), height: Math.abs(a[1]! - b[1]!),
  }
}

export function toPdf(view: Projection, { x, y, width, height }: Box): Box {
  return bounds(view.convertToPdfPoint(x, y), view.convertToPdfPoint(x + width, y + height))
}

export function toScreen(view: Projection, { x, y, width, height }: Box): Box {
  return bounds(view.convertToViewportPoint(x, y), view.convertToViewportPoint(x + width, y + height))
}

export function overlaps(box: Box, others: Box[]) {
  return others.some(other =>
    box.x < other.x + other.width && box.x + box.width > other.x &&
    box.y < other.y + other.height && box.y + box.height > other.y)
}

export function localPoint(
  { x, y }: Point, clientBounds: Pick<DOMRect, 'top'|'left'|'width'|'height'>, view: Size,
): Point {
  return {
    x: (x - clientBounds.left) * view.width / clientBounds.width,
    y: (y - clientBounds.top) * view.height / clientBounds.height,
  }
}

export function moveTo(page: Size, box: Size, origin: Point): Box {
  return {
    width: box.width, height: box.height,
    x: clamp(origin.x, 0, Math.max(0, page.width - box.width)),
    y: clamp(origin.y, 0, Math.max(0, page.height - box.height)),
  }
}

/** Size and margins are physical points, independent of the document UserUnit. */
export function place(
  page: Size, preferred: Size, preset: string, scale: number, center?: Point,
): Box | null {
  const minW = MINIMUM.width * scale, minH = MINIMUM.height * scale
  if (page.width < minW || page.height < minH) return null
  const width = clamp(preferred.width * scale, minW, Math.min(page.width, MAX_STAMP_SIDE * scale))
  const height = clamp(preferred.height * scale, minH, Math.min(page.height, MAX_STAMP_SIDE * scale))
  const padX = Math.min(18 * scale, (page.width - width) / 2)
  const padY = Math.min(18 * scale, (page.height - height) / 2)
  const x = preset.endsWith('left') ? padX : preset.endsWith('right') ? page.width - width - padX : (page.width - width) / 2
  const y = preset.startsWith('top') ? padY : preset.startsWith('bottom') ? page.height - height - padY : (page.height - height) / 2
  return moveTo(page, { width, height }, center ? { x: center.x - width / 2, y: center.y - height / 2 } : { x, y })
}

/** Pivot about the opposite corner. With aspect lock both dimensions are
 * constrained by a single factor, preventing a distorted box at page edges. */
export function resize(
  page: Size, box: Box, corner: Corner, delta: Point, minimum: Size, locked: boolean, maxSide = MAX_STAMP_SIDE,
): Box {
  const left = corner.endsWith('w'), top = corner.startsWith('n')
  const maxW = Math.min(maxSide, left ? box.x + box.width : page.width - box.x)
  const maxH = Math.min(maxSide, top ? box.y + box.height : page.height - box.y)
  let width = box.width + (left ? -delta.x : delta.x)
  let height = box.height + (top ? -delta.y : delta.y)
  if (locked) {
    const factor = (box.width * width + box.height * height) / (box.width ** 2 + box.height ** 2)
    const k = clamp(factor,
      Math.max(minimum.width / box.width, minimum.height / box.height),
      Math.min(maxW / box.width, maxH / box.height))
    width = box.width * k
    height = box.height * k
  } else {
    width = clamp(width, minimum.width, maxW)
    height = clamp(height, minimum.height, maxH)
  }
  return {
    x: left ? box.x + box.width - width : box.x,
    y: top ? box.y + box.height - height : box.y,
    width, height,
  }
}

export function guides(page: Size, box: Box, scale: number) {
  const marks = (origin: number, length: number, size: number) => {
    const margin = Math.min(18 * scale, size / 2)
    const threshold = Math.min(4, size * 0.02)
    if (Math.abs(origin + length / 2 - size / 2) <= threshold) return size / 2
    if (Math.abs(origin - margin) <= threshold) return margin
    if (Math.abs(origin + length - size + margin) <= threshold) return size - margin
    return null
  }
  return { x: marks(box.x, box.width, page.width), y: marks(box.y, box.height, page.height) }
}

