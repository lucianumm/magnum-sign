import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useState, useRef, useCallback, type ChangeEvent } from 'react'
import {
  ArrowRight,
  Download,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  PanelsTopLeft,
  ArrowUpRight,
  LockKeyhole,
  Maximize2,
  Settings2,
  ShieldCheck,
  FileSearch,
  ArrowLeft,
  X,
  LoaderCircle,
  ScanEye,
  Check,
  FilePlus2,
  FileSignature,
  AlertTriangle,
  RefreshCw,
  Info,
} from 'lucide-react'
import { useApp, loadSettings, patch } from '../stores/app'
import { put, amend, recover, forget, checkpoint } from '../services/vault'
import { Native } from '../services/native'
import { desktop, core as coreInfo, discardResult, saveVerified } from '../services/platform'
import { safeName, validPdf, currentPdf, LIMIT, download } from '../utils/files'
import { Preferences } from '../settings/Preferences'
import {
  CertArea,
  Selector,
  Dialog,
  CertDetails,
  Rows,
  ReportList,
  chain,
  rev,
  status,
} from '../components/Common'
import { connect, cancel, prepare, approve, clearError, fail } from '../signing/operation'
import {
  defaultView,
  type Prepared,
  type Position,
  type Results,
  type LocalFile,
  type ViewState,
} from '../types'
import { Support, project } from '../components/Support'
import { Paper } from '../components/Paper'
import './style.css'
const Viewer = lazy(() => import('../viewer/Viewer').then((m) => ({ default: m.Viewer })))
const detached = desktop || new URLSearchParams(location.search).has('editor')
const startReview = new URLSearchParams(location.search).has('review')
const initialUrl = location.href
const releaseUrl = project + '/releases/download/' + coreInfo.release
const coreInstaller = releaseUrl + '/Magnum-Sign-Core-Chrome-' + coreInfo.version + '-x64.msi'
const selectedCert = () => useApp.getState().certs.find((c) => c.id === useApp.getState().selected)
function edit(change: Parameters<typeof amend>[0]) {
  patch(change)
  void amend(change).catch(() =>
    patch({ error: 'Não foi possível atualizar a cópia de recuperação da sessão.' }),
  )
}
function setPos(pos: Position | null) {
  edit({ pos })
}
function setCert(selected: string) {
  edit({ selected })
}
function setView(view: ViewState) {
  edit({ view })
}
function showFailure(message: string) {
  patch({ error: message, pos: null })
}
async function activeEditor() {
  if (desktop) return
  const { editor } = await chrome.storage.session.get('editor')
  if (typeof editor !== 'number') return
  try {
    const win = await chrome.windows.get(editor, { populate: true })
    if (win.tabs?.some((t) => t.url?.startsWith(chrome.runtime.getURL('index.html?editor'))))
      return editor
  } catch {
    /* janela já encerrada */
  }
  await chrome.storage.session.remove('editor')
}
async function openWindow(review = false) {
  const state = useApp.getState()
  if (state.busy) return
  patch({ busy: 'Abrindo o editor em uma janela…' })
  const id = await activeEditor()
  if (typeof id === 'number') {
    await chrome.windows.update(id, { focused: true })
  } else {
    await checkpoint(state)
    await chrome.windows.create({
      type: 'popup',
      width: Math.min(1060, screen.availWidth || 1060),
      height: Math.min(810, screen.availHeight || 810),
      url: chrome.runtime.getURL('index.html?editor' + (review ? '&review' : '')),
      focused: true,
    })
  }
  patch({ busy: '' })
  window.close()
}
function DocumentInput({ open }: { open: (f: LocalFile) => Promise<void> }) {
  const file = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  async function read(item?: File) {
    if (!item) return
    clearError()
    try {
      if (item.size > LIMIT) throw new Error('O arquivo ultrapassa o limite de 32 MB.')
      patch({ busy: 'Carregando PDF…' })
      await open(validPdf({ name: item.name, bytes: new Uint8Array(await item.arrayBuffer()) }))
    } catch (e) {
      fail(e)
    }
  }
  return (
    <section
      className={'drop ' + (over ? 'over' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void read(e.dataTransfer.files[0])
      }}
    >
      <input
        hidden
        type="file"
        accept=".pdf,application/pdf"
        ref={file}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          void read(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <Paper />
      <h2>{over ? 'Solte o PDF para abrir' : 'Assine seu PDF'}</h2>
      <p>Arraste um arquivo para cá · Até 32 MB</p>
      <button className="primary" onClick={() => file.current?.click()}>
        <FolderOpen size={17} />
        Selecionar documento
      </button>
      {!detached && (
        <button
          className="link"
          onClick={() => {
            patch({ busy: 'Obtendo o PDF da aba…' })
            void currentPdf()
              .then(open)
              .catch(() =>
                fail(
                  new Error('Não foi possível obter o PDF desta aba. Selecione o arquivo manualmente.'),
                ),
              )
          }}
        >
          <PanelsTopLeft size={15} /> Usar PDF da aba atual
        </button>
      )}
    </section>
  )
}
type Modal =
  'settings' | 'help' | 'cert' | 'check' | 'review' | 'full' | 'discard' | 'uncertain' | 'other' | null
function App() {
  const state = useApp()
  const { link, file, pos, result, version: core, settings, busy, error, code, uncertain } = state
  const cert = selectedCert() || null
  const [modal, setModal] = useState<Modal>(null),
    [preview, setPreview] = useState(false),
    [init, setInit] = useState(true)
  const [info, setInfo] = useState<Prepared>(),
    [reports, setReports] = useState<Results['reports']>([])
  const [filename, setFilename] = useState(''),
    [saved, setSaved] = useState(false),
    [rendered, setRendered] = useState(false)
  const [signing, setSigning] = useState(false)
  const [reviewId, setReviewId] = useState('')
  const close = () => setModal(null)
  const doPrepare = useCallback(
    (inspect = false) =>
      prepare(
        inspect,
        (info) => {
          setInfo(info)
          setModal('review')
        },
        (r) => {
          setReports(r)
          setModal('check')
        },
        () => {
          setInfo(undefined)
          setModal(null)
        },
      ),
    [],
  )
  useEffect(() => {
    if (!reviewId || !rendered) return
    setReviewId('')
    if (pos && cert?.id === reviewId && cert.canSign && !busy && !modal) void doPrepare()
  }, [reviewId, rendered, pos, cert, busy, modal, doPrepare])
  useEffect(() => {
    const theme = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () =>
      (document.documentElement.dataset.theme =
        settings.theme === 'auto' ? (theme.matches ? 'dark' : 'light') : settings.theme)
    apply()
    theme.addEventListener('change', apply)
    return () => theme.removeEventListener('change', apply)
  }, [settings.theme])
  useEffect(() => {
    void (async () => {
      const current = !desktop && detached ? (await chrome.windows.getCurrent()).id : undefined
      const existing = await activeEditor()
      if (existing !== undefined && existing !== current) {
        setModal('other')
        setInit(false)
        return
      }
      if (!desktop && detached) await chrome.storage.session.set({ editor: current })
      if (startReview) history.replaceState(null, '', initialUrl.split('&')[0])
      await loadSettings()
      const session = await recover().catch((e) => {
        fail(e)
        return null
      })
      if (session) {
        patch(session)
        if (session.uncertain) setModal('uncertain')
        if (session.result) setFilename(session.file.name)
      }
      setInit(false)
      await connect()
      if (
        detached &&
        startReview &&
        session?.pos &&
        !session.uncertain &&
        !session.result &&
        selectedCert()?.id === session.selected
      ) {
        setReviewId(session.selected)
      }
    })().catch((e) => {
      setInit(false)
      fail(e)
    })
  }, [doPrepare])
  async function open(f: LocalFile) {
    await put(f, useApp.getState().selected, null)
    discardResult()
    clearError()
    patch({ file: f, pos: null, view: defaultView, result: undefined, busy: '', uncertain: false })
    setPreview(false)
    setSaved(false)
  }
  async function clear() {
    if (signing) return
    cancel()
    clearError()
    close()
    patch({ busy: 'Limpando o documento…' })
    discardResult()
    try {
      await forget()
    } catch {
      patch({ error: 'Falha ao limpar a cópia temporária. Tente novamente nas configurações.' })
    }
    patch({ file: null, pos: null, view: defaultView, result: undefined, uncertain: false, busy: '' })
    setSaved(false)
    setPreview(false)
    setInfo(undefined)
    setReviewId('')
  }
  async function validate() {
    if (!cert) return
    close()
    patch({ busy: 'Verificando o certificado…' })
    let n: Native | undefined
    try {
      n = new Native()
      await n.version()
      const value = await n.check(cert.id, settings.online)
      if (value.id !== cert.id)
        throw new Error('A identidade recebida não corresponde ao certificado selecionado.')
      patch({ certs: state.certs.map((c) => (c.id === cert.id ? value : c)), busy: '' })
      setModal('cert')
    } catch (e) {
      fail(e)
    } finally {
      n?.close()
    }
  }
  async function confirm() {
    if (!info || signing) return
    close()
    setSigning(true)
    const ok = await approve(info)
    setSigning(false)
    setInfo(undefined)
    if (ok) {
      setFilename(useApp.getState().file!.name)
      setPreview(settings.openAfter)
      setSaved(false)
    }
  }
  async function save() {
    if (!result || !file || busy) return false
    clearError()
    patch({ busy: 'Aguardando o salvamento…' })
    try {
      if (desktop) await saveVerified(safeName(filename), result.sha256)
      else await download(file.bytes, filename, settings.saveAs)
      setSaved(true)
      patch({ busy: '' })
      return true
    } catch {
      fail(new Error('O salvamento foi cancelado ou interrompido. Seu PDF continua nesta janela.'))
      return false
    }
  }
  const canAddSignature = file && result && file.bytes.length <= LIMIT && result.reports.length < 32
  async function addSignature() {
    if (!file || !canAddSignature || busy || signing || uncertain) return
    if (!saved && !(await save())) return
    patch({ busy: 'Abrindo a cópia assinada…' })
    try {
      // A próxima revisão começa nos bytes já conferidos. Exige nova posição e autorização.
      await open({ bytes: file.bytes, name: safeName(filename) })
      setInfo(undefined)
      setReports([])
      setReviewId('')
    } catch (e) {
      fail(e)
    }
  }
  const addSignatureButton = canAddSignature && (
    <button className="secondary" disabled={!!busy} onClick={() => void addSignature()}>
      <FileSignature size={16} />
      {saved ? 'Adicionar outra assinatura' : 'Salvar e adicionar outra assinatura'}
    </button>
  )
  const wide = !!file && (!result || preview)
  const wideClass = detached ? 'floating' : wide ? 'expanded' : 'compact'
  const checking = link === 'checking' || link === 'found'
  const action = () => {
    if (!detached) void openWindow(true).catch(fail)
    else void doPrepare()
  }
  const online = link === 'ready'
  return (
    <main className={'app ' + wideClass + (desktop ? ' desktop' : '')}>
      <div className="contents" inert={!!busy}>
        <header>
          <div className="identity">
            <img src="/icons/emblema.png" width="40" height="40" alt="" />
            <div>
              <h1>
                Magnum <span>Sign</span>
              </h1>
              <div>{desktop ? 'Desktop · Windows' : 'Assinador Digital'}</div>
            </div>
          </div>
          {wide && (
            <div className="filename truncate" title={file.name}>
              {file.name}
            </div>
          )}
          <div className="headerActions">
            <span
              className={'connection ' + (online ? 'ok' : '')}
              title={online ? 'Magnum Sign Core ' + core : 'Magnum Sign Core'}
            >
              <i />
              {checking ? 'Verificando' : online ? 'Conectado' : 'Desconectado'}
            </span>
            {wide && !detached && (
              <button
                className="icon"
                aria-label="Ampliar em janela"
                title="Ampliar em janela"
                onClick={() => void openWindow().catch(fail)}
              >
                <Maximize2 size={17} />
              </button>
            )}
            <button
              aria-label="Configurações"
              className="icon"
              title="Configurações"
              onClick={() => setModal('settings')}
            >
              <Settings2 size={20} />
            </button>
          </div>
        </header>
        {error && (file || !['VERSION', 'MISSING', 'FORBIDDEN'].includes(code)) && (
          <div className="alert" role="alert">
            <AlertTriangle size={16} />
            <div className="flex-1">
              {error}
              {code && (
                <details>
                  <summary>Detalhes técnicos</summary>
                  {code}
                </details>
              )}
            </div>
            <button className="icon" aria-label="Fechar aviso" onClick={clearError}>
              <X size={16} />
            </button>
          </div>
        )}
        {init ? (
          <div className="waiting">
            <LoaderCircle className="spin" />
            Iniciando…
          </div>
        ) : !file ? (
          <>
            <div className="home">
              <DocumentInput open={open} />
              <CertArea
                refresh={() => {
                  clearError()
                  void connect()
                }}
                choose={setCert}
                help={() => setModal('help')}
                detail={() => setModal('cert')}
              />
            </div>
            <footer>
              <span>
                <LockKeyhole size={13} />
                Processamento local
              </span>
              <Support />
            </footer>
          </>
        ) : result && !preview ? (
          <div className="finished scroll">
            <div className="finishBody">
              <div className="success">
                <FileCheck2 size={25} />
              </div>
              <h2>PDF assinado</h2>
              <p className="truncate" title={file.name}>
                {file.name}
              </p>
              <div className="card py-1 px-4 mt-3 mb-2">
                <Rows
                  items={[
                    ['Signatário', result.certificate.name],
                    ['Certificado', result.certificate.type + ' · ' + result.certificate.issuer],
                    [
                      'Data declarada',
                      result.reports.at(-1)?.date
                        ? new Date(result.reports.at(-1)!.date!).toLocaleString('pt-BR')
                        : 'Não informada',
                    ],
                    ['Integridade', <span className="flag">Confirmada</span>],
                    ['Assinaturas no PDF', result.reports.length],
                    ['Cadeia', chain[result.certificate.chain]],
                    ['Revogação', rev[result.certificate.revocation]],
                    ['Conformidade', 'Não atestada pelo Core'],
                    ['Carimbo', result.reports.at(-1)?.timestamp],
                  ]}
                />
              </div>
              <div className="row">
                <button className="link" onClick={() => setModal('full')}>
                  Ver detalhes
                </button>
                <button
                  className="link"
                  onClick={() => {
                    const url = 'https://validar.iti.gov.br/'
                    if (desktop) window.open(url, '_blank', 'noopener,noreferrer')
                    else void chrome.tabs.create({ url })
                  }}
                >
                  Validar no ITI <ExternalLink size={12} />
                </button>
              </div>
              <label className="field">
                Nome do arquivo
                <input
                  maxLength={185}
                  value={filename}
                  onChange={(e) => {
                    setSaved(false)
                    setFilename(e.target.value)
                  }}
                  onBlur={() => setFilename(safeName(filename))}
                />
              </label>
              <button className="primary w-full mt-3" onClick={() => void save()}>
                {saved ? <Check size={16} /> : <Download size={16} />}
                {saved ? 'Salvo · salvar outra cópia' : 'Salvar PDF assinado'}
              </button>
              {canAddSignature && <div className="grid mt-2">{addSignatureButton}</div>}
              <div className="row mt-3">
                <button className="link" onClick={() => setPreview(true)}>
                  <ScanEye size={15} />
                  Abrir documento
                </button>
                <button
                  className="link"
                  onClick={() => {
                    if (saved) void clear()
                    else setModal('discard')
                  }}
                >
                  <FilePlus2 size={15} />
                  Assinar outro documento
                </button>
              </div>
              <div className="finishSupport"><Support /></div>
            </div>
          </div>
        ) : (
          <>
            <Suspense fallback={<div className="waiting">Carregando o visualizador…</div>}>
              <Viewer
                onReady={setRendered}
                key={result ? 'read' : 'edit'}
                bytes={file.bytes}
                position={pos}
                onPosition={setPos}
                initialView={state.view}
                onView={result ? undefined : setView}
                stamp={settings.stamp}
                defaults={settings.defaults}
                cert={cert}
                readOnly={!!result}
                onError={showFailure}
              />
            </Suspense>
            <div className="tools">
              {result ? (
                <>
                  <button className="secondary" onClick={() => setPreview(false)}>
                    <ArrowLeft size={16} />
                    Voltar ao resultado
                  </button>
                  {addSignatureButton}
                  <button className="primary" onClick={() => void save()}>
                    <Download size={16} />
                    Salvar PDF assinado
                  </button>
                </>
              ) : (
                <>
                  <button className="link" onClick={() => void clear()}>
                    <ArrowLeft size={15} />
                    Fechar PDF
                  </button>
                  {online && state.certs.length > 0 ? (
                    <>
                      <Selector onChange={setCert} />
                      {cert && (
                        <button
                          className="icon"
                          aria-label="Detalhes do certificado"
                          title={status[cert.status] || 'Detalhes do certificado'}
                          onClick={() => setModal('cert')}
                        >
                          <Info size={17} />
                        </button>
                      )}
                      <button
                        className="icon"
                        aria-label="Atualizar certificados"
                        title="Atualizar certificados"
                        onClick={() => {
                          clearError()
                          void connect()
                        }}
                      >
                        <RefreshCw size={16} />
                      </button>
                    </>
                  ) : (
                    <button
                      className="link"
                      disabled={checking}
                      onClick={() => {
                        clearError()
                        void connect()
                      }}
                    >
                      {checking ? 'Detectando…' : 'Atualizar certificados'}
                    </button>
                  )}
                  {!desktop && !online && !checking && !uncertain && (
                    <button className="link" onClick={() => setModal('help')}>
                      Corrigir conexão
                    </button>
                  )}
                  <button
                    className="icon"
                    title="Verificar assinaturas do documento"
                    aria-label="Verificar assinaturas do documento"
                    onClick={() => void doPrepare(true)}
                    disabled={!online}
                  >
                    <FileSearch size={19} />
                  </button>
                  <button
                    className="primary"
                    disabled={!rendered || !pos || !cert?.canSign || !online || uncertain}
                    title={
                      !cert?.canSign
                        ? 'Escolha um certificado apto'
                        : !pos
                          ? 'Adicione uma assinatura'
                          : 'Revisar a operação'
                    }
                    onClick={action}
                  >
                    Revisar e assinar
                    <ArrowRight size={16} />
                  </button>
                </>
              )}
            </div>
          </>
        )}
        {modal === 'settings' && (
          <Dialog title="Configurações" onClose={close}>
            <Preferences close={close} clear={() => setModal('discard')} />
          </Dialog>
        )}
        {modal === 'cert' && cert && (
          <Dialog title="Dados do certificado" onClose={close}>
            <CertDetails c={cert} />
            <button className="secondary w-full mt-3" onClick={() => void validate()}>
              Revalidar {settings.online ? 'online' : 'localmente'}
            </button>
          </Dialog>
        )}
        {!desktop && modal === 'help' && (
          <Dialog title="Conectar ao Core" onClose={close}>
            {chrome.runtime.id !== coreInfo.extensionId ? (
              <>
                <p>Esta cópia usa outro identificador. Abra a extensão oficial da Chrome Web Store.</p>
                <a className="primary mt-3" target="_blank" rel="noopener noreferrer"
                  href={'https://chromewebstore.google.com/detail/' + coreInfo.extensionId}>
                  Abrir na loja <ArrowUpRight size={16} />
                </a>
              </>
            ) : (
              <>
                {link === 'forbidden' && (
                  <p><strong>O Chrome negou o acesso.</strong> O Core experimental aceita apenas a extensão antiga. Uma política da organização também pode bloquear a conexão.</p>
                )}
                <p>Salve os PDFs e instale o Core {coreInfo.version} da loja com seu usuário do Windows. Ele substitui o Core experimental. O Desktop funciona separadamente.</p>
                <a className="primary mt-3" target="_blank" rel="noopener noreferrer" href={coreInstaller}>
                  Baixar Core {coreInfo.version} para Chrome · Windows x64 <ArrowUpRight size={16} />
                </a>
                <p>O instalador ainda não tem assinatura de código. Confira o{' '}
                  <a className="underline" target="_blank" rel="noopener noreferrer" href={releaseUrl + '/SHA256SUMS.txt'}>SHA-256</a> antes de executar.
                </p>
                <p>Se o acesso continuar bloqueado, confira as políticas do Chrome com o administrador.</p>
              </>
            )}
            <button
              className="secondary mt-3"
              onClick={() => {
                close()
                clearError()
                void connect()
              }}
            >
              Verificar novamente
            </button>
          </Dialog>
        )}
        {modal === 'check' && (
          <Dialog title="Assinaturas existentes" onClose={close}>
            <ReportList rows={reports} />
          </Dialog>
        )}
        {modal === 'full' && result && (
          <Dialog title="Detalhes da verificação" onClose={close}>
            <Rows items={[['SHA-256 do PDF', result.sha256]]} />
            <ReportList rows={result.reports} />
            <details>
              <summary>Certificado utilizado</summary>
              <CertDetails c={result.certificate} />
            </details>
          </Dialog>
        )}
        {modal === 'discard' && (
          <Dialog title="Encerrar sessão?" onClose={close}>
            <p>A cópia temporária será apagada. Salve o PDF assinado antes de continuar.</p>
            <button className="secondary w-full mt-4" onClick={() => void clear()}>
              Limpar e fechar
            </button>
          </Dialog>
        )}
        {modal === 'uncertain' && (
          <Dialog title="Operação interrompida" onClose={close}>
            <p>
              Confira se já recebeu o documento assinado. A operação anterior não será repetida. Para
              iniciar uma nova assinatura, feche este PDF e selecione o original novamente.
            </p>
          </Dialog>
        )}
        {modal === 'other' && (
          <Dialog title="Sessão em andamento" onClose={() => window.close()}>
            <p>O editor está aberto em outra janela.</p>
            <button
              className="primary w-full mt-3"
              onClick={() => void openWindow().catch(() => location.reload())}
            >
              Voltar ao editor
            </button>
          </Dialog>
        )}
        {modal === 'review' && info && file && pos && (
          <Dialog
            title="Revisar assinatura"
            onClose={() => {
              close()
              cancel()
            }}
          >
            <Rows
              items={[
                ['Documento', file.name],
                ['Signatário', info.certificate.name],
                ['Certificado', info.certificate.type + ' · ' + info.certificate.issuer],
                ['Série', info.certificate.serial],
                [
                  'Local do selo',
                  'Página ' + pos.page + ' de ' + info.info.pageCount + ' · ' + settings.stamp.model,
                ],
                [
                  'Posição no PDF',
                  [pos.x, pos.y].map((n) => n.toFixed(2)).join(', ') +
                    ' · ' +
                    pos.width.toFixed(1) +
                    ' × ' +
                    pos.height.toFixed(1) +
                    ' · ' +
                    pos.rotation +
                    '°',
                ],
                ['Motivo', settings.stamp.reason],
                ['Local declarado', settings.stamp.location],
                ['Cadeia', chain[info.certificate.chain]],
                ['Revogação', rev[info.certificate.revocation]],
                [
                  'Perfil',
                  settings.tsaUrl
                    ? 'ETSI + RFC 3161'
                    : settings.basicIcp && info.certificate.icpBrasil
                      ? 'PAdES · AD-RB 1.3'
                      : 'PAdES · ETSI',
                ],
                ['Autoridade de tempo', settings.tsaUrl],
                ['Assinaturas prévias', info.info.signatureCount],
              ]}
            />
            <details>
              <summary>SHA-256 do documento</summary>
              <code>{info.sha256}</code>
            </details>
            {info.info.warnings.map((w) => (
              <p className="note" key={w}>
                {w}
              </p>
            ))}
            {info.certificate.revocation !== 'good' && (
              <p className="note">
                A revogação não foi comprovada. Verifique o risco antes de autorizar.
              </p>
            )}
            <p>
              O certificado público será incluído no PDF e pode revelar dados pessoais. A confirmação
              final ocorrerá no Windows.
            </p>
            <div className="stickyBar row">
              <button
                className="secondary"
                onClick={() => {
                  close()
                  cancel()
                }}
              >
                Cancelar
              </button>
              <button className="primary" onClick={() => void confirm()}>
                <ShieldCheck size={16} />
                Confirmar e assinar
              </button>
            </div>
          </Dialog>
        )}
      </div>
      {busy && (
        <div className="busy" role="status">
          <div className="card">
            <LoaderCircle size={24} className="spin" />
            <strong>{busy}</strong>
            {!signing && busy.match(/sessão|Transferindo|permissões|Conferindo/) && (
              <button className="link" onClick={cancel}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
