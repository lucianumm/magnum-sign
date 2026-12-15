import { useState, useEffect, type ReactNode } from 'react'
import { Trash2, ExternalLink } from 'lucide-react'
import { useApp, patch } from '../stores/app'
import { settings, type Settings, type Stamp, type Results } from '../types'
import { amend } from '../services/vault'
import { StampPreview } from '../viewer/StampPreview'
import { Rows } from '../components/Common'
import { Support, project } from '../components/Support'
import { z } from 'zod'
import { desktop, readPreference, writePreference } from '../services/platform'
const records = z.array(
  z.object({
    id: z.string(),
    file: z.string(),
    date: z.string(),
    cert: z.string(),
    summary: z.string(),
  }),
)
async function read() {
  return records.safeParse(await readPreference('history')).data || []
}
export async function remember(name: string, result: Results) {
  const file = name.replace(/(?:\d[\s./-]*){11,14}/g, '***')
  const entry = {
    id: crypto.randomUUID(),
    file,
    date: new Date().toISOString(),
    cert: result.certificate.id.slice(-8),
    summary: 'Integridade confirmada',
  }
  await writePreference('history', [entry, ...(await read())].slice(0, 100))
}
function History() {
  const [items, set] = useState<z.infer<typeof records>>([])
  useEffect(() => {
    void read().then(set)
  }, [])
  async function remove(id?: string) {
    const history = items.filter((i) => id && i.id !== id)
    await writePreference('history', history)
    set(history)
  }
  return (
    <div>
      {items.length === 0 ? (
        <p>Histórico vazio.</p>
      ) : (
        <button type="button" className="link" onClick={() => void remove()}>
          Limpar histórico
        </button>
      )}
      {items.map((i) => (
        <div key={i.id} className="row py-2">
          <div className="min-w-0">
            <strong className="truncate block">{i.file}</strong>
            <p>
              {new Date(i.date).toLocaleString('pt-BR')} · {i.cert} · {i.summary}
            </p>
          </div>
          <button
            className="icon"
            aria-label="Excluir registro"
            type="button"
            onClick={() => void remove(i.id)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}
function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="field">
      {title}
      {children}
    </label>
  )
}
function Toggle({ title, yes, set }: { title: string; yes: boolean; set: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={yes} onChange={(e) => set(e.target.checked)} />
      {title}
    </label>
  )
}
export function validEndpoint(address: string) {
  try {
    if (!address) return true
    if (/[^!-~]|[\\#]/.test(address) || !/^https:\/\/[^/]*\./i.test(address)) return false
    const uri = new URL(address)
    const host = uri.hostname.replace(/\.$/, '')
    return (
      !uri.username &&
      !uri.password &&
      !uri.port &&
      host.includes('.') &&
      !/^\d+(?:\.\d+){3}$/.test(host) &&
      !/(?:^|\.)(?:local|localhost|home\.arpa)$/.test(host) &&
      !uri.hostname.startsWith('[')
    )
  } catch {
    return false
  }
}
export function Preferences({ close, clear }: { close: () => void; clear: () => void }) {
  const { settings: current, certs, version, link, selected } = useApp()
  const [s, set] = useState(current),
    [missing, warn] = useState('')
  const change = (data: Partial<Settings>) => set({ ...s, ...data })
  const look = (data: Partial<Stamp>) => change({ stamp: { ...s.stamp, ...data } })
  const dims = (data: Partial<Settings['defaults']>) => change({ defaults: { ...s.defaults, ...data } })
  const a = s.stamp
  async function save() {
    try {
      if (!validEndpoint(s.tsaUrl)) throw new Error()
      const data = settings.parse(s)
      const chosen =
        data.preferred !== current.preferred && certs.some((c) => c.id === data.preferred && c.canSign)
          ? data.preferred
          : selected
      await writePreference('settings', data)
      if (chosen !== selected) await amend({ selected: chosen })
      patch({ settings: data, selected: chosen })
      close()
    } catch {
      warn('Confira as dimensões e o endereço HTTPS da autoridade de carimbo.')
    }
  }
  return (
    <form
      className="prefs"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <details open>
        <summary>Geral</summary>
        <div className="grid grid-cols-2 gap-3">
          <Field title="Tema">
            <select
              value={s.theme}
              onChange={(e) => change({ theme: e.target.value as Settings['theme'] })}
            >
              <option value="auto">Automático</option>
              <option value="light">Claro</option>
              <option value="dark">Escuro</option>
            </select>
          </Field>
          <Field title="Idioma">
            <select defaultValue="pt-BR">
              <option value="pt-BR">Português (BR)</option>
            </select>
          </Field>
        </div>
        <Field title="Certificado preferencial">
          <select value={s.preferred} onChange={(e) => change({ preferred: e.target.value })}>
            <option value="">Perguntar se houver mais de um</option>
            {s.preferred && !certs.some((c) => c.canSign && c.id === s.preferred) && (
              <option value={s.preferred}>Indisponível · {s.preferred.slice(-6)}</option>
            )}
            {certs
              .filter((c) => c.canSign)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.id.slice(-6)}
                </option>
              ))}
          </select>
        </Field>
        {!desktop && <Toggle title="Perguntar onde salvar" yes={s.saveAs} set={(saveAs) => change({ saveAs })} />}
        <Toggle
          title="Abrir o PDF após assinar"
          yes={s.openAfter}
          set={(openAfter) => change({ openAfter })}
        />
      </details>
      <details>
        <summary>Aparência da assinatura</summary>
        <div className="sample">
          <span>Prévia do selo</span>
          <div>
            <StampPreview cert={certs.find(c => c.id === selected) ?? null} stamp={a}
              width={Math.max(144, Math.min(600,s.defaults.width))}
              height={Math.max(48, Math.min(400,s.defaults.height))} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field title="Modelo">
            <select value={a.model} onChange={(e) => look({ model: e.target.value as Stamp['model'] })}>
              {['Classic', 'Minimal', 'Legal', 'Premium'].map((m) => (
                <option key={m} value={m.toLowerCase()}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
          <Field title="Alinhamento">
            <select value={a.align} onChange={(e) => look({ align: e.target.value as Stamp['align'] })}>
              <option value="left">Esquerda</option>
              <option value="center">Centro</option>
              <option value="right">Direita</option>
            </select>
          </Field>
          <Field title="Largura (pt)">
            <input
              type="number"
              required
              min={144}
              max={600}
              value={s.defaults.width || ''}
              onChange={(e) => dims({ width: +e.target.value })}
            />
          </Field>
          <Field title="Altura (pt)">
            <input
              type="number"
              required
              min={48}
              max={400}
              value={s.defaults.height || ''}
              onChange={(e) => dims({ height: +e.target.value })}
            />
          </Field>
        </div>
        <Field title="Posição inicial">
          <select
            value={s.defaults.preset}
            onChange={(e) => dims({ preset: e.target.value as Settings['defaults']['preset'] })}
          >
            {Object.entries({
              'bottom-right': 'Inferior direito',
              'bottom-left': 'Inferior esquerdo',
              'bottom-center': 'Inferior centralizado',
              'top-left': 'Superior esquerdo',
              'top-right': 'Superior direito',
              manual: 'Manual',
            }).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field title={'Opacidade do fundo · ' + Math.round(a.opacity * 100) + '%'}>
          <input
            type="range"
            value={a.opacity}
            min={0}
            max={1}
            step={0.05}
            onChange={(e) => look({ opacity: +e.target.value })}
          />
        </Field>
        <div className="stampChoices">{(
          [
            ['logo', 'Símbolo do escudo'],
            ['brand', 'Marca Magnum Sign'],
            ['showDocument', 'CPF ou CNPJ mascarado'],
            ['showIssuer', 'Autoridade certificadora'],
            ['showDate', 'Data e hora declaradas'],
            ['monochrome', 'Monocromático'],
          ] as const
        ).map(([k, title]) => (
          <Toggle key={k} title={title} yes={a[k]} set={(v) => look({ [k]: v })} />
        ))}</div>
        <Field title="Motivo da assinatura">
          <input maxLength={100} value={a.reason} onChange={(e) => look({ reason: e.target.value })} />
        </Field>
        <Field title="Local declarado">
          <input
            maxLength={100}
            value={a.location}
            onChange={(e) => look({ location: e.target.value })}
          />
        </Field>
        <p>
          O modelo Minimal omite detalhes. O certificado público incorporado ao PDF pode conter
          identificadores completos.
        </p>
      </details>
      <details>
        <summary>Segurança</summary>
        <p>
          Cadeia e integridade são obrigatórias. O Core usa primeiro os dados já disponíveis no
          Windows e consulta automaticamente a AC quando isso não basta para validar uma assinatura.
          A AC pode ver seu IP e o horário da consulta. O PDF permanece no computador.
        </p>
        <Toggle
          title="Sempre consultar online durante a validação"
          yes={s.online}
          set={(online) => change({ online })}
        />
        <Field title="Política de assinatura">
          <select
            value={s.basicIcp ? 'icp' : 'etsi'}
            onChange={(e) => change({ basicIcp: e.target.value === 'icp' })}
          >
            <option value="icp">AD-RB 1.3 quando ICP-Brasil confirmada</option>
            <option value="etsi">PAdES ETSI sem política explícita</option>
          </select>
        </Field>
        <Field title="Carimbo RFC 3161 · endereço opcional">
          <input
            type="url"
            maxLength={500}
            placeholder="https://"
            value={s.tsaUrl}
            onChange={(e) => change({ tsaUrl: e.target.value.trim() })}
          />
        </Field>
        <p>
          Com carimbo, o perfil será ETSI. A autoridade configurada recebe o resumo da assinatura. A
          verificação da cadeia do carimbo usa a rede. Em caso de falha, a operação é interrompida.
        </p>
        <button type="button" className="link" onClick={clear}>
          Limpar sessão temporária e fechar o PDF
        </button>
      </details>
      <details>
        <summary>Histórico local</summary>
        <Toggle
          title="Registrar operações neste dispositivo"
          yes={s.history}
          set={(history) => change({ history })}
        />
        <p>
          Até 100 registros com nome do arquivo, data, final do identificador e resultado. Desativar não
          exclui registros anteriores.
        </p>
        <History />
      </details>
      <details>
        <summary>Sobre o Magnum Sign</summary>
        <p>Uma ferramenta gratuita da Lumen Axis · AGPLv3</p>
        <div className="row">
          <a className="link" href={project + '/issues'} target="_blank" rel="noreferrer">Suporte <ExternalLink size={13}/></a>
          <a className="link" href={project} target="_blank" rel="noreferrer">Código-fonte <ExternalLink size={13}/></a>
          <Support />
        </div>
        <Rows
          items={[
            desktop ? ['Desktop', import.meta.env.VITE_DESKTOP_VERSION] : ['Extensão', chrome.runtime.getManifest().version],
            ['Core', version || 'Indisponível'],
            ['Conexão', link === 'ready' ? 'Conectado' : 'Indisponível'],
          ]}
        />
        {Object.entries({
          manual: 'Manual do usuário',
          privacidade: 'Privacidade',
          dependencias: 'Licenças',
        }).map(([k, v]) => (
          <a
            className="link mr-3"
            key={k}
            href={'/licenses/' + k + '.txt'}
            target="_blank"
            rel="noreferrer"
          >
            {v}
            <ExternalLink size={12} />
          </a>
        ))}
      </details>
      {missing && <p role="alert">{missing}</p>}
      <div className="stickyBar">
        <button className="primary w-full" type="submit">
          Salvar configurações
        </button>
      </div>
    </form>
  )
}
