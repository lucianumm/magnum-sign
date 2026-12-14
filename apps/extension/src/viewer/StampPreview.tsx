import type { Certificate, Stamp } from '../types'
import type { Size } from './geometry'
import { useId } from 'react'

export type PreviewProps = { cert: Certificate | null; stamp: Stamp }
// The native field and this SVG use the same normalized drawing area. The
// time is intentionally a label here; the Core sets it when signing.
export function StampPreview({ cert, stamp, width = 288, height = 90 }: PreviewProps & Partial<Size>) {
  const clip = useId()
  const minimal = stamp.model === 'minimal', premium = stamp.model === 'premium'
  const mono = stamp.monochrome || stamp.model === 'legal'
  const ink = mono ? '#000' : '#101827'
  const gray = mono ? ink : '#334155'
  const accent = mono ? ink : '#9e7d3f'
  const edge = mono ? ink : premium ? accent : '#c4ccd5'
  const logo = stamp.logo && !minimal
  const scale = Math.min(width / 288, height / 90)
  const w = width / scale, h = height / scale
  const start = logo ? 55 : 12, end = w - 12
  const x = stamp.align === 'left' ? start : stamp.align === 'right' ? end : (start + end) / 2
  const anchor = stamp.align === 'left' ? 'start' : stamp.align === 'right' ? 'end' : 'middle'
  const id = [
    stamp.showDocument && cert?.document,
    cert?.icpBrasil ? 'Certificado digital ICP-Brasil' : 'Certificado digital',
  ].filter(Boolean).join('  ·  ')
  const lines = [
    id, stamp.showDate && 'Data e hora declaradas ao assinar',
    stamp.showIssuer && !minimal && cert?.issuer && 'AC: ' + cert.issuer,
  ].filter((line): line is string => !!line)
  const fit = (line: string, size: number) => Math.min(size, (end - start) / Math.max(1, line.length * .64))
  const name = cert?.name || 'Selecione um certificado'
  const top = (h - 28 - lines.length * 10) / 2
  return (
    <svg className="msv-preview" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <rect width={w} height={h} fill="white" fillOpacity={stamp.opacity} />
      {minimal
        ? <line x1="1" x2="1" y1="0" y2={h} stroke={accent} strokeWidth="2" />
        : <rect x=".5" y=".5" width={w - 1} height={h - 1} fill="none" stroke={edge} strokeWidth=".8" />}
      {premium && <rect x="3" y="3" width={w - 6} height={h - 6} fill="none" stroke={accent} strokeWidth=".35" />}
      {logo && <>
        {mono || stamp.opacity === 0 ? <g transform={`translate(10 ${(h + 38) / 2}) scale(1 -1)`} fill="none" stroke={premium ? accent : ink}
          strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 36 30 31 30 20C30 12 25 6 16 2 7 6 2 12 2 20L2 31Z" strokeWidth="1.9"/>
          <path d="M9 17V27L16 20 23 27V20" strokeWidth="2.35"/>
          <path d="M12 14 16 10 23 17" stroke={accent} strokeWidth="2"/>
        </g> : <><defs><clipPath id={clip}><rect x="9" y={(h - 34) / 2} width="34" height="34" rx="6" /></clipPath></defs><image clipPath={`url(#${clip})`} x="9" y={(h - 34) / 2} width="34" height="34" href="/icons/emblema.png" /></>}
        <line x1="47" x2="47" y1="11" y2={h - 11} stroke={edge} strokeWidth=".45" />
      </>}
      <g fill={gray} textAnchor={anchor} fontFamily="Inter Variable, Inter, Arial, sans-serif">
        <text x={x} y={top + 1} fontSize="7.25" fontWeight="700" fill={premium ? accent : gray}>ASSINADO DIGITALMENTE POR</text>
        <text x={x} y={top + 15} fontSize={fit(name, minimal ? 14 : 12)} fill={ink} fontWeight="700">{name}</text>
        {lines.map((line, i) => <text key={i} x={x} y={top + 27 + i * 10} fontSize={fit(line, 7.8)}>{line}</text>)}
        {!minimal && <text x={start} y={h - 8} textAnchor="start" fontSize="6.6">Verificação: validar.iti.gov.br</text>}
        {stamp.brand && <text x={end} y={h - 8} textAnchor="end" fill={premium ? accent : gray} fontWeight="700" fontSize="6.4">Assinado com Magnum Sign</text>}
      </g>
    </svg>
  )
}
