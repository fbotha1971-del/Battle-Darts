import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MarkIcon } from './Board.tsx'
import { NUMBERS_PER_SIDE, type GameView, type Mark } from '../../shared/game.ts'
import { KillerRules } from './Killer.tsx'
import { KricketRules } from './Kricket.tsx'
import { SevensRules } from './Sevens.tsx'
import { X01Rules } from './X01.tsx'

export function Notice({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  if (!children) return null
  return (
    <div className="notice" role="alert">
      <span>{children}</span>
      {onClose && (
        <button className="plain" onClick={onClose}>
          Close
        </button>
      )}
    </div>
  )
}

export function NoGame({ code, goHome }: { code: string; goHome: () => void }) {
  return (
    <main className="narrow">
      <h1>No game here</h1>
      <p>There is no game with the code {code}. Check the code with whoever set it up.</p>
      <button className="primary" onClick={goHome}>
        Go to the start page
      </button>
    </main>
  )
}

/** Asks for a second tap before doing something that can't be taken back. */
export function SureButton({ label, sure, onSure, disabled }: {
  label: string
  sure: string
  onSure: () => void
  disabled?: boolean
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      className={armed ? 'small armed' : 'small'}
      disabled={disabled}
      onClick={() => {
        if (armed) onSure()
        setArmed(!armed)
      }}
    >
      {armed ? sure : label}
    </button>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button className="small" onClick={() => ref.current?.close()}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** How many secret numbers a side has left. */
export function Pips({ left }: { left: number }) {
  return (
    <span className="pips" role="img" aria-label={`${left} numbers left`}>
      {Array.from({ length: NUMBERS_PER_SIDE }, (_, i) => (
        <i key={i} className={i < left ? 'on' : ''} />
      ))}
    </span>
  )
}

export function Key({ mark, children }: { mark: Mark; children: ReactNode }) {
  return (
    <span className="key">
      <svg viewBox="-8 -8 16 16" aria-hidden="true" className={`swatch swatch-${mark}`}>
        <rect x="-8" y="-8" width="16" height="16" rx="3" />
        <MarkIcon mark={mark} />
      </svg>
      {children}
    </span>
  )
}

export function Rules({ game }: { game?: Pick<GameView, 'game' | 'level'> }) {
  if (!game || game.game === 'battle') return <BattleRules />
  if (game.game === 'kricket') return <KricketRules />
  if (game.game === 'sevens') return <SevensRules />
  return game.game === 'killer' ? <KillerRules level={game.level} /> : <X01Rules start={game.game} />
}

function BattleRules() {
  return (
    <div className="rules">
      <p>Everyone gets three secret numbers. Find the others' numbers and knock them out. Last one standing wins.</p>
      <ul>
        <li>The app draws who starts. Whoever sets up the games never starts two in a row.</li>
        <li>Throw three darts, then tap where they landed.</li>
        <li>Two darts in the same number, or one double or treble, closes it. Hits don't carry over to your next turn.</li>
        <li>The bull doesn't count.</li>
      </ul>
      <div className="keys">
        <Key mark="own">Your number</Key>
        <Key mark="closed">You closed it, and nobody had it</Key>
        <Key mark="taken">An opponent's number, knocked out</Key>
        <Key mark="lost">Your number, knocked out</Key>
      </div>
      <ul>
        <li>If you hit an opponent's number, they confirm it before it counts. They can dispute where the darts landed.</li>
        <li>Close your own number and you lose it too. It turns gold on your opponents' boards.</li>
        <li>In teams, partners share three numbers and take turns throwing. One phone per team is enough.</li>
      </ul>
    </div>
  )
}
