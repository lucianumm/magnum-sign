import { z } from 'zod'
export const sha256 = z.string().regex(/^[0-9A-F]{64}$/)
const thumbprint = z.string().regex(/^[0-9A-F]{40}$/)
export const quarterTurn = z.number().int().min(0).max(270).multipleOf(90)
export type ViewState = { turn: number; zoom: 'fit' | 'width' | number }
export const viewState = z.object({
  turn: quarterTurn,
  zoom: z.union([z.literal('fit'), z.literal('width'), z.number().min(0.1).max(5)]),
})
export const defaultView: ViewState = { turn: 0, zoom: 'width' }
const page = z.number().int().min(1).max(1000)
export const certificate = z.object({
  id: sha256,
  name: z.string(),
  document: z.string().nullable(),
  company: z.string().nullable(),
  responsible: z.string().nullable(),
  issuer: z.string(),
  subject: z.string(),
  issuerDn: z.string(),
  serial: z.string(),
  thumbprint,
  notBefore: z.string(),
  notAfter: z.string(),
  algorithm: z.string(),
  purposes: z.array(z.string()),
  policies: z.array(z.string()),
  hasKey: z.boolean(),
  chain: z.enum(['trusted', 'untrusted', 'unknown']),
  revocation: z.enum(['good', 'revoked', 'unknown']),
  provider: z.string().nullable(),
  type: z.string(),
  status: z.string(),
  canSign: z.boolean(),
  icpBrasil: z.boolean(),
})
export type Certificate = z.infer<typeof certificate>
export const position = z.object({
  page,
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: quarterTurn,
})
export type Position = z.infer<typeof position>
export const stamp = z.object({
  model: z.enum(['classic', 'minimal', 'legal', 'premium']),
  logo: z.boolean(),
  brand: z.boolean(),
  showDocument: z.boolean(),
  showIssuer: z.boolean(),
  showDate: z.boolean(),
  monochrome: z.boolean(),
  opacity: z.number().min(0).max(1),
  align: z.enum(['left', 'center', 'right']),
  reason: z.string().max(100),
  location: z.string().max(100),
})
export type Stamp = z.infer<typeof stamp>
export const settings = z.object({
  theme: z.enum(['light', 'dark', 'auto']),
  preferred: z.string(),
  saveAs: z.boolean(),
  openAfter: z.boolean(),
  history: z.boolean(),
  online: z.boolean(),
  basicIcp: z.boolean(),
  tsaUrl: z.string().max(500),
  stamp,
  defaults: z.object({
    width: z.number().min(144).max(600),
    height: z.number().min(48).max(400),
    preset: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right', 'bottom-center', 'manual']),
  }),
})
export type Settings = z.infer<typeof settings>
export const initial: Settings = {
  theme: 'auto',
  preferred: '',
  saveAs: true,
  openAfter: false,
  history: false,
  online: false,
  basicIcp: true,
  tsaUrl: '',
  stamp: {
    model: 'classic',
    logo: true,
    brand: true,
    showDocument: true,
    showIssuer: true,
    showDate: true,
    monochrome: false,
    opacity: 1,
    align: 'left',
    reason: '',
    location: '',
  },
  defaults: { width: 288, height: 90, preset: 'bottom-right' },
}
export const report = z.object({
  name: z.string(),
  thumbprint: z.string(),
  integrity: z.boolean(),
  legacySha1: z.boolean().optional(),
  coversWholeDocument: z.boolean(),
  revision: z.number(),
  date: z.string().nullable(),
  policy: z.string(),
  timestamp: z.string(),
  chain: certificate.shape.chain,
  revocation: certificate.shape.revocation,
})
export const results = z.object({
  reports: z.array(report).min(1).max(32),
  certificate,
  sha256,
  size: z
    .number()
    .int()
    .positive()
    .max(40 * 1024 * 1024),
})
export type Results = z.infer<typeof results>
export const prepared = z.object({
  binding: sha256,
  info: z.object({
    pageCount: page,
    signatureCount: z.number().int().min(0).max(31),
    warnings: z.array(z.string()),
  }),
  certificate,
  sha256,
})
export type Prepared = z.infer<typeof prepared>
export type LocalFile = { name: string; bytes: Uint8Array }
