import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { findOnPage, folded, type Hit } from './textSearch'
export type { Hit } from './textSearch'

type Props = {
  doc: PDFDocumentProxy; current: number
  onHit: (hit: Hit | null) => void
  onClose: () => void
}

export function SearchBox({ doc, current, onHit, onClose }: Props) {
  const [term, setTerm] = useState('')
  const [message, setMessage] = useState('')
  const [match, setMatch] = useState<number | null>(null)
  const ongoing = useRef<AbortController | null>(null)
  useEffect(() => () => { ongoing.current?.abort() }, [])
  async function search(step: 1 | -1) {
    const query = folded(term.trim())
    if (!query) return
    ongoing.current?.abort()
    const request = new AbortController()
    ongoing.current = request
    const start = (match === null ? current : match + step) - 1
    try {
      for (let i = 0; i < doc.numPages; i++) {
        const pageNumber = ((start + i * step) % doc.numPages + doc.numPages) % doc.numPages + 1
        setMessage('Buscando · ' + (i + 1) + '/' + doc.numPages)
        const page = await doc.getPage(pageNumber)
        if (request.signal.aborted) return
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)])
        const result = await findOnPage(page, query, signal).finally(() => page.cleanup())
        if (request.signal.aborted) return
        if (result) {
          setMatch(pageNumber)
          setMessage('Pág. ' + pageNumber)
          onHit(result)
          return
        }
      }
      setMessage('Nada encontrado')
      onHit(null)
    } catch {
      if (!request.signal.aborted) setMessage('Busca indisponível')
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void search(1)
  }
  return <form className="msv-search" role="search" onSubmit={submit}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
    <Search size={15} />
    <input autoFocus type="search" aria-label="Pesquisar no documento" placeholder="Pesquisar no documento" value={term} maxLength={96}
      onChange={event => {
        ongoing.current?.abort()
        setTerm(event.currentTarget.value)
        setMessage('')
        setMatch(null)
        onHit(null)
      }} />
    <span role="status">{message}</span>
    <button type="button" title="Página anterior com este texto" aria-label="Página anterior com este texto" disabled={!term.trim()}
      onClick={() => void search(-1)}><ChevronUp /></button>
    <button type="submit" title="Próxima página com este texto" aria-label="Próxima página com este texto" disabled={!term.trim()}><ChevronDown /></button>
    <button type="button" title="Fechar busca" aria-label="Fechar busca" onClick={onClose}><X /></button>
  </form>
}

