import { useState } from 'react'
import type { Me } from '../../shared/api.ts'
import { api, messageOf } from './api.ts'
import { GAME_NAME, GAMES, type GameName } from '../../shared/game.ts'
import { canStart, priceOf, rand } from '../../shared/pricing.ts'
import { Board } from './Board.tsx'
import { KillerRules } from './Killer.tsx'
import { KricketRules } from './Kricket.tsx'
import { AccessNote, PaySheet } from './Pay.tsx'
import { Scan } from './Scan.tsx'
import { QR, SendButtons } from './Share.tsx'
import { Notice, Rules, Sheet } from './ui.tsx'
import { SevensRules } from './Sevens.tsx'
import { X01Rules } from './X01.tsx'

type Props = {
  me: Me | null
  error: string | null
  refresh: () => Promise<void>
  open: (code: string) => void
  openStats: () => void
}

const TAGLINE: Record<GameName, string> = {
  battle: 'Hunt their secret numbers',
  killer: 'Scoreboard, Easy or Pro',
  501: 'Count down, finish on a double',
  301: 'The shorter countdown',
  kricket: 'Bat for runs, then bowl them out',
  sevens: 'From 1 to 7, with traps on the way',
}

export function Home({ me, error, refresh, open, openStats }: Props) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rules, setRules] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [inviting, setInviting] = useState(false)
  /** The game they want to unlock, or null for all of them. */
  const [paying, setPaying] = useState<{ game: GameName | null } | null>(null)
  const resume = me?.games[0]
  const access = me?.access

  const create = async (game: GameName) => {
    setBusy(true)
    setProblem(null)
    try {
      open((await api<{ code: string }>('POST', '/games', { game })).code)
    } catch (err) {
      setProblem(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <main className="home">
      <div className="hero">
        <h1 className="title">
          Battle
          <br />
          Darts
        </h1>
        <Board marks={{ 20: 'own', 6: 'closed', 11: 'own', 17: 'taken', 2: 'own' }} />
      </div>
      <p className="lead">Three secret numbers each. Find theirs before they find yours.</p>
      <Notice>{problem ?? error}</Notice>

      {resume && (
        <button className="primary" onClick={() => open(resume)}>
          Back to game {resume}
        </button>
      )}

      {me?.user ? (
        <section>
          <h2>Start a game</h2>
          <div className="side-by-side games">
            {GAMES.map((game) => {
              const locked = access && !canStart(access, game)
              return (
                <button key={game} disabled={busy} onClick={() => (locked ? setPaying({ game }) : create(game))}>
                  <strong>{GAME_NAME[game]}</strong>
                  <small>{locked ? `Unlock for ${rand(priceOf(access, game)!)}` : TAGLINE[game]}</small>
                </button>
              )
            })}
          </div>
          {access && <AccessNote access={access} unlock={() => setPaying({ game: null })} />}
          <button onClick={() => setScanning(true)}>Scan to join a game</button>
          <button onClick={openStats}>
            Stats and friends
            {me.requests > 0 && <span className="count">{me.requests === 1 ? '1 request' : `${me.requests} requests`}</span>}
          </button>
          <p className="quiet">
            Signed in as {me.user.name}.{' '}
            <button className="plain" onClick={() => void api('POST', '/logout', {}).then(refresh)}>
              Sign out
            </button>
          </p>
        </section>
      ) : (
        me && (
          <section>
            <h2>Start a game</h2>
            <p className="quiet">The person who starts the game needs an account. Everyone else just scans the code.</p>
            <SignIn done={refresh} />
          </section>
        )
      )}

      <section>
        <h2>Invite friends to the app</h2>
        <p className="quiet">Send them a link, or let them scan a code from your phone.</p>
        <SendButtons
          subject="Join me on Battle Darts"
          text="Join me on Battle Darts. It's Battleships on a real dartboard, with Killer, 501, 301, Kricket and 7's too. Open the link and create an account to start your own games."
          url={location.origin}
        />
        <button onClick={() => setInviting(true)}>Scan to invite</button>
      </section>
      <button className="plain" onClick={() => setRules(true)}>
        How to play
      </button>
      {paying && access && <PaySheet access={access} game={paying.game} onClose={() => setPaying(null)} />}
      {scanning && <Scan found={open} onClose={() => setScanning(false)} />}
      {inviting && (
        <Sheet title="Scan to invite" onClose={() => setInviting(false)}>
          <p>Ask your friend to point their phone's camera at this code. It opens Battle Darts, where they can create an account.</p>
          <QR url={location.origin} label="QR code to open Battle Darts" />
        </Sheet>
      )}
      {rules && (
        <Sheet title="How to play" onClose={() => setRules(false)}>
          <h3>Battle Darts</h3>
          <Rules />
          <h3>Killer</h3>
          <KillerRules />
          <h3>501 and 301</h3>
          <X01Rules />
          <h3>Kricket</h3>
          <KricketRules />
          <h3>7's</h3>
          <SevensRules />
        </Sheet>
      )}
    </main>
  )
}

export function SignIn({ done }: { done: () => Promise<void> }) {
  const [isNew, setIsNew] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await api('POST', isNew ? '/register' : '/login', Object.fromEntries(new FormData(e.currentTarget)))
      await done()
    } catch (err) {
      setProblem(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      {isNew && (
        <label>
          Your name
          <input name="name" required maxLength={16} autoComplete="nickname" />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          required
          minLength={isNew ? 8 : undefined}
          autoComplete={isNew ? 'new-password' : 'current-password'}
        />
        {isNew && <small>At least 8 characters</small>}
      </label>
      <Notice>{problem}</Notice>
      <button className="primary" disabled={busy}>
        {isNew ? 'Create account' : 'Sign in'}
      </button>
      <button type="button" className="plain" onClick={() => (setIsNew(!isNew), setProblem(null))}>
        {isNew ? 'I already have an account' : 'I need an account'}
      </button>
    </form>
  )
}
