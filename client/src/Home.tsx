import { useState } from 'react'
import type { Me } from '../../shared/api.ts'
import { api, messageOf } from './api.ts'
import type { GameName } from '../../shared/game.ts'
import { Board } from './Board.tsx'
import { KillerRules } from './Killer.tsx'
import { KricketRules } from './Kricket.tsx'
import { SendButtons } from './Share.tsx'
import { Notice, Rules, Sheet } from './ui.tsx'
import { X01Rules } from './X01.tsx'

type Props = {
  me: Me | null
  error: string | null
  refresh: () => Promise<void>
  open: (code: string) => void
}

export function Home({ me, error, refresh, open }: Props) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rules, setRules] = useState(false)
  const [code, setCode] = useState('')
  const resume = me?.games[0]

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
            <button disabled={busy} onClick={() => create('battle')}>
              <strong>Battle Darts</strong>
              <small>Hunt their secret numbers</small>
            </button>
            <button disabled={busy} onClick={() => create('killer')}>
              <strong>Killer</strong>
              <small>Scoreboard, Easy or Pro</small>
            </button>
            {(['501', '301'] as const).map((game) => (
              <button key={game} disabled={busy} onClick={() => create(game)}>
                <strong>{game}</strong>
                <small>{game === '501' ? 'Count down, finish on a double' : 'The shorter countdown'}</small>
              </button>
            ))}
            <button disabled={busy} onClick={() => create('kricket')}>
              <strong>Kricket</strong>
              <small>Bat for runs, then bowl them out</small>
            </button>
          </div>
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
        <h2>Join a game</h2>
        <p className="quiet">Scan the QR code on the host's phone with your camera, or type the code under it.</p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.length === 5) open(code)
          }}
        >
          <input
            aria-label="Game code"
            className="code-input"
            value={code}
            maxLength={5}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          />
          <button disabled={code.length !== 5}>Join</button>
        </form>
      </section>

      <section>
        <h2>Invite friends to the app</h2>
        <p className="quiet">Send them a link so they can start games of their own.</p>
        <SendButtons
          subject="Join me on Battle Darts"
          text="Join me on Battle Darts. It's Battleships on a real dartboard, with Killer, 501, 301 and Kricket too. Open the link and create an account to start your own games."
          url={location.origin}
        />
      </section>
      <button className="plain" onClick={() => setRules(true)}>
        How to play
      </button>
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
