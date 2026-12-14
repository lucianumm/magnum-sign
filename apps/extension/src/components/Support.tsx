import { ArrowUpRight, Heart } from 'lucide-react'
import { useState } from 'react'
import { Dialog } from './Common'

export const project = 'https://github.com/lucianumm/magnum-sign'
export const donate = 'https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603'

export function Support() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="link support" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Heart size={14} aria-hidden /> Apoiar o projeto
    </button>
    {open && <Dialog title="Apoiar o Magnum Sign" onClose={() => setOpen(false)}>
      <div className="supportContent">
        <div className="gift"><Heart size={25} aria-hidden /></div>
        <h3>Doação anônima para o público</h3>
        <p>Seu nome não será publicado. O Magnum Sign é gratuito e a contribuição é opcional.</p>
        <p>A Stripe solicita seu e-mail e processa o pagamento para a Lumen Axis. Ambas podem ter acesso aos dados da transação.</p>
        <a className="primary" href={donate} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
          Doar pela Stripe <ArrowUpRight size={16} aria-hidden />
        </a>
        <small>O PDF e o certificado ficam fora da doação.</small>
      </div>
    </Dialog>}
  </>
}
