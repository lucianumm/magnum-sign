import { X, ShieldCheck, ShieldAlert, RefreshCw, ChevronDown, Fingerprint, ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useApp } from '../stores/app'
import { core, desktop } from '../services/platform'
import type { Certificate, Results } from '../types'
export const date = (s: string) => new Date(s).toLocaleDateString('pt-BR')
export const chain = {
  trusted: 'Confiável no Windows',
  untrusted: 'Não confiável',
  unknown: 'Não verificada',
}
export const rev = { good: 'Sem revogação detectada', revoked: 'Revogado', unknown: 'Não verificada' }
export const status: Record<string, string> = {
  ready: 'Disponível',
  expiring: 'Próximo do vencimento',
  expired: 'Expirado',
  revoked: 'Revogado',
  future: 'Ainda não válido',
  noKey: 'Sem chave privada',
  untrusted: 'Cadeia não confiável',
  unknown: 'Revogação não verificada',
  disconnected: 'Token desconectado',
  unavailable: 'Provedor indisponível',
  unsupported: 'Uso ou algoritmo incompatível',
}
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
      aria-label={title}
    >
      <div className="dialogHead">
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Fechar" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="dialogBody">{children}</div>
    </dialog>
  )
}
export function Rows({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl>
      {items
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  )
}
export function CertDetails({ c }: { c: Certificate }) {
  return (
    <Rows
      items={[
        ['Titular', c.name],
        ['Identificador', c.document],
        ['Razão social', c.company],
        ['Responsável', c.responsible],
        ['Tipo', c.type],
        ['Emissor', c.issuer],
        ['Validade', date(c.notBefore) + ' a ' + date(c.notAfter)],
        ['Cadeia', chain[c.chain]],
        ['Revogação', rev[c.revocation]],
        ['ICP-Brasil', c.icpBrasil ? 'Raiz e política identificadas' : 'Não confirmada'],
        ['Chave privada', c.hasKey ? 'Associada' : 'Ausente'],
        ['Provedor', c.provider],
        ['Algoritmo', c.algorithm],
        ['Finalidade', c.purposes.join(', ')],
        ['Políticas', c.policies.join(', ')],
        ['Série', c.serial],
        ['Subject', c.subject],
        ['Issuer', c.issuerDn],
        ['Thumbprint', c.thumbprint],
        ['SHA-256', c.id],
      ]}
    />
  )
}
export function ReportList({ rows }: { rows: Results['reports'] }) {
  return (
    <>
      {!rows.length ? (
        <p>Não há campos assinados neste PDF.</p>
      ) : (
        <p className="note">
          A integridade de uma revisão não confirma a confiança no signatário nem autoriza alterações
          posteriores.
        </p>
      )}
      {rows.map((r) => (
        <section className="block" key={r.name}>
          <h3>Revisão {r.revision}</h3>
          <Rows
            items={[
              [
                'Integridade',
                !r.integrity
                  ? 'Não confirmada'
                  : r.legacySha1
                    ? 'Confere com SHA-1 (algoritmo antigo)'
                    : 'Confirmada',
              ],
              [
                'Cobertura',
                !r.integrity ? 'Não confirmada' : r.coversWholeDocument ? 'Arquivo completo' : 'Há revisão posterior',
              ],
              ['Cadeia local', chain[r.chain]],
              ['Revogação local', rev[r.revocation]],
              ['Política', r.policy],
              ['Carimbo', r.timestamp],
              ['Campo', r.name],
              ['Thumbprint', r.thumbprint],
              ['Data declarada', r.date && new Date(r.date).toLocaleString('pt-BR')],
            ]}
          />
        </section>
      ))}
    </>
  )
}
export function Selector({ onChange }: { onChange: (id: string) => void }) {
  const { certs, selected } = useApp()
  const current = certs.find(c => c.id === selected)
  return (
    <label className={'switchCert' + (current ? ' chosen' : '')}>
      <select
        title={current ? current.name + ' · ' + current.type + ' · ' + date(current.notAfter) + ' · ' + current.id.slice(-6) : 'Escolher certificado'}
        aria-label="Certificado digital"
        value={selected}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Escolher certificado</option>
        {certs.map((c) => (
          <option key={c.id} value={c.id}>
            {!c.canSign ? (status[c.status] || 'Indisponível') + ' · ' : ''}
            {c.name} · {c.type} · {date(c.notAfter)} · {c.id.slice(-6)}
          </option>
        ))}
      </select>
      {current && <span aria-hidden="true" className="certName truncate">{current.name}</span>}
      <ChevronDown size={15} />
    </label>
  )
}
export function CertArea({
  refresh,
  choose,
  help,
  detail,
}: {
  refresh: () => void
  choose: (id: string) => void
  help: () => void
  detail: () => void
}) {
  const { link, certs, selected } = useApp()
  const c = certs.find((c) => c.id === selected)
  const loading = link === 'checking' || link === 'found'
  return (
    <section className="certSection">
      <div className="row gap-2 mb-2">
        <h2>Certificado digital</h2>
        <button disabled={loading} className="link" onClick={refresh}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
          {link === 'missing' ? 'Verificar novamente' : 'Atualizar'}
        </button>
      </div>
      <div className="card cert">
        <div className={'medal ' + (c && !c.canSign ? 'warning' : '')}>
          {!c ? <Fingerprint /> : !c.canSign ? <ShieldAlert /> : <ShieldCheck />}
        </div>
        <div className="min-w-0 flex-1">
          {loading ? (
            <p role="status">
              {link === 'checking' ? 'Verificando o Magnum Sign Core…' : 'Detectando certificados…'}
            </p>
          ) : link !== 'ready' && desktop ? (
            <>
              <strong>O componente integrado não respondeu</strong>
              <p>Atualize a lista ou repare o Magnum Sign Desktop nos aplicativos do Windows.</p>
            </>
          ) : link !== 'ready' ? (
            <>
              <strong>
                {link === 'missing' ? 'Core não encontrado'
                  : link === 'forbidden' ? 'Acesso ao Core bloqueado'
                  : link === 'version' ? 'Versão do Core incompatível'
                  : 'Falha ao consultar o Core'}
              </strong>
              <p>
                {link === 'forbidden'
                  ? 'Confira a edição do Core e as políticas do Chrome.'
                  : 'Use o Core ' + core.version + ' para a extensão da loja.'}
              </p>
              <button className="link" onClick={help}>
                {link === 'missing' ? 'Instalar componente' : 'Corrigir conexão'} <ArrowUpRight size={12} />
              </button>
              <span className="mx-2" aria-hidden="true">·</span>
              <a className="link" href="/licenses/manual.txt" target="_blank" rel="noreferrer">
                Ajuda de instalação
              </a>
            </>
          ) : certs.length === 0 ? (
            <>
              <strong>Nenhum certificado encontrado</strong>
              <p>Instale um certificado ou conecte o token e atualize a lista.</p>
            </>
          ) : (
            <>
              <Selector onChange={choose} />
              {c ? (
                <>
                  <p className="truncate" title={c.issuer}>
                    {c.issuer}
                  </p>
                  <p>
                    {c.type} · {c.status === 'expired' ? 'Venceu em' : 'Válido até'} {date(c.notAfter)}
                  </p>
                  <div className="row gap-2">
                    <small
                      className={'flag ' + (!c.canSign ? 'bad' : c.status !== 'ready' ? 'warn' : '')}
                    >
                      {status[c.status] || c.status}
                    </small>
                    <button className="link" onClick={detail}>
                      Detalhes
                    </button>
                  </div>
                </>
              ) : (
                <p>{certs.length} certificados encontrados. Selecione um para conferir os detalhes.</p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
