import { useEffect, useState, type ReactNode } from 'react'
import {
  ChevronLeft, ChevronRight, ChevronsLeftRight, FileDown, Focus, Link2,
  Minus, MousePointer2, PanelLeft, Plus, RotateCw, Scan, Search, SquarePen, Trash2, Unlink2,
} from 'lucide-react'
import type { Position } from '../types'
import { clamp, MAX_STAMP_SIDE, MINIMUM, type Size } from './geometry'
import type { Zoom } from './layout'

type FieldProps = {
  name: string; value: number; min: number; max: number; commit: (v: number) => void
}
function Field({ name, value, min, max, commit }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => { setDraft(null) }, [value])
  return <input aria-label={name} type="number" inputMode="numeric" min={min} max={max}
    value={draft ?? Math.round(value)}
    onFocus={event => event.currentTarget.select()}
    onChange={event => setDraft(event.currentTarget.value)}
    onBlur={() => {
      if (draft !== null && draft !== '' && Number.isFinite(Number(draft))) commit(clamp(Math.round(Number(draft)), min, max))
      setDraft(null)
    }}
    onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === 'Escape') { event.preventDefault(); setDraft(null) }
    }} />
}

type ToolProps = { title: string; click: () => void; disabled?: boolean; active?: boolean; children: ReactNode }
function Tool({ title, click, disabled, active, children }: ToolProps) {
  return <button type="button" title={title} aria-label={title} aria-pressed={active} disabled={disabled}
    onClick={click}>{children}</button>
}

type ToolbarProps = {
  thumbs: boolean; toggleThumbs: () => void
  count: number; current: number; go: (page: number) => void
  scale: number; zoom: Zoom; setZoom: (zoom: Zoom) => void
  rotate: () => void; search: boolean; toggleSearch: () => void
}
export function Toolbar(p: ToolbarProps) {
  return <div className="msv-toolbar" role="group" aria-label="Visualização do documento">
    <Tool title="Miniaturas" active={p.thumbs} click={p.toggleThumbs}><PanelLeft /></Tool>
    <i />
    <Tool title="Página anterior" disabled={p.current <= 1} click={() => p.go(p.current - 1)}><ChevronLeft /></Tool>
    <div className="msv-page-number">
      <Field name="Número da página" value={p.current} min={1} max={p.count} commit={p.go} />
      <span>/ {p.count}</span>
    </div>
    <Tool title="Próxima página" disabled={p.current >= p.count} click={() => p.go(p.current + 1)}><ChevronRight /></Tool>
    <i />
    <Tool title="Diminuir zoom" disabled={p.scale <= 0.1} click={() => p.setZoom(clamp(p.scale / 1.25, 0.1, 5))}><Minus /></Tool>
    <button className="msv-zoom" type="button" title="Restaurar zoom de 100%" onClick={() => p.setZoom(1)}>{Math.round(p.scale * 100)}%</button>
    <Tool title="Aumentar zoom" disabled={p.scale >= 5} click={() => p.setZoom(clamp(p.scale * 1.25, 0.1, 5))}><Plus /></Tool>
    <Tool title="Ajustar à largura" active={p.zoom === 'width'} click={() => p.setZoom('width')}><ChevronsLeftRight /></Tool>
    <Tool title="Ajustar à página" active={p.zoom === 'fit'} click={() => p.setZoom('fit')}><Scan /></Tool>
    <i />
    <Tool title="Girar visualização" click={p.rotate}><RotateCw /></Tool>
    <Tool title="Pesquisar" active={p.search} click={p.toggleSearch}><Search /></Tool>
  </div>
}

type PlacementProps = {
  current: number; count: number; position: Position | null
  sealCount: number
  size: Size; preset: string; locked: boolean; notice: string
  lock: () => void; change: (dim: keyof Size, value: number) => void
  choose: (page: number, preset: string) => void
  remove: () => void; focus: () => void; model: string
}
const presets = [
  ['top-left','Superior esquerdo'], ['top-right','Superior direito'],
  ['bottom-left','Inferior esquerdo'], ['bottom-right','Inferior direito'],
  ['bottom-center','Inferior centralizado'], ['manual','Manual'],
] as const
export function PlacementPanel(p: PlacementProps) {
  return <aside className="msv-panel" aria-label="Posicionamento da assinatura">
    <div className="msv-panel-title"><SquarePen size={16} /> Assinatura</div>
    {p.position ? <div className="msv-selection">
      <button type="button" onClick={p.focus} title="Localizar assinatura"><Focus size={15}/> Pág. {p.position.page}</button>
      <Tool title="Excluir posição" click={p.remove}><Trash2 /></Tool>
    </div> : <button type="button" className="msv-add" onClick={() => p.choose(p.current, p.preset)}>
      <Plus size={15} /> Adicionar assinatura
    </button>}
    {p.position && p.position.page !== p.current && <button type="button" className="msv-action"
      onClick={() => p.choose(p.current, p.preset)}>Mover para a pág. {p.current}</button>}
    <label className="msv-place">
      Posição
      <select value={p.preset} onChange={event => p.choose(p.current, event.currentTarget.value)}>
        {presets.map(([key,name]) => <option key={key} value={key}>{name}</option>)}
        {p.sealCount > 0 && <optgroup label="Nesta página">
          {Array.from({ length: Math.min(p.sealCount, 32) }, (_, i) =>
            <option key={i} value={'seal-' + i}>Sobre o selo {i + 1}</option>)}
        </optgroup>}
      </select>
    </label>
    <div className="msv-fields">
      <label>Largura
        <Field name="Largura em pontos" value={p.size.width} min={MINIMUM.width} max={MAX_STAMP_SIDE} commit={v => p.change('width', v)} />
      </label>
      <Tool title="Manter proporção" active={p.locked} click={p.lock}>
        {p.locked ? <Link2 /> : <Unlink2 />}
      </Tool>
      <label>Altura
        <Field name="Altura em pontos" value={p.size.height} min={MINIMUM.height} max={MAX_STAMP_SIDE} commit={v => p.change('height', v)} />
      </label>
    </div>
    <div className="msv-meta">Pontos (pt) · <span>{p.model}</span></div>
    {p.count > 1 && <button className="msv-action" type="button" onClick={() => p.choose(p.count, p.preset)}>
      <FileDown size={15}/> Usar última página
    </button>}
    {p.notice
      ? <p className="msv-notice" role="alert">{p.notice}</p>
      : <p className="msv-hint"><MousePointer2 size={14} />
        {p.position ? 'Arraste o selo ou clique na página para movê-lo. Ajuste pelos cantos ou use as setas.' : 'Escolha a página e adicione a assinatura. Você poderá ajustar a posição antes de assinar.'}
      </p>}
  </aside>
}

