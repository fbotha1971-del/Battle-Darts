import QRCode from 'qrcode'
import { useMemo, useState } from 'react'
import type { Me, Snapshot } from '../../shared/api.ts'
import { MAX_PLAYERS, startProblem, type Seat } from '../../shared/game.ts'
import { api, messageOf, useAct, useSteady, useWakeLock, type Live } from './api.ts'
import { SignIn } from './Home.tsx'
import { Notice, Rules, Sheet, SureButton } from './ui.tsx'

export function JoinForm({ snap, me, joined, goHome }: {
  snap: Snapshot
  me: Me | null
  joined: () => void
  goHome: () => void
}) {
  const { game } = snap
  const [name, setName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const value = name ?? me?.user?.name ?? ''
  const closed =
    game.phase !== 'lobby'
      ? 'This game has already started. Ask the host for a rematch when it ends, then scan the code again.'
      : game.seats.length >= MAX_PLAYERS
        ? 'This game is full.'
        : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await api('POST', `/games/${game.code}/join`, { name: value })
      joined()
    } catch (err) {
      setProblem(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <main className="narrow">
      <h1>Join the game</h1>
      <p>
        {game.seats.map((s) => s.name).join(', ')} {game.seats.length === 1 ? 'is' : 'are'} in game {game.code}.
      </p>
      {closed ? (
        <>
          <Notice>{closed}</Notice>
          <button onClick={goHome}>Go to the start page</button>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          <label>
            Your name
            <input value={value} onChange={(e) => setName(e.target.value)} required maxLength={16} autoComplete="nickname" />
          </label>
          <Notice>{problem}</Notice>
          <button className="primary" disabled={busy}>
            Join
          </button>
        </form>
      )}
    </main>
  )
}

function QR({ url }: { url: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
    let d = ''
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`
    return { size: modules.size, path: d }
  }, [url])
  return (
    <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="QR code to join this game">
      <path d={path} />
    </svg>
  )
}

export function Lobby({ live, snap, me, refresh, goHome }: {
  live: Live
  snap: Snapshot
  me: Me | null
  refresh: () => Promise<void>
  goHome: () => void
}) {
  useWakeLock()
  const { game, online } = snap
  const { send, busy, error, clear } = useAct(game.code, snap.version)
  const [rules, setRules] = useState(false)
  const [copied, setCopied] = useState(false)
  const isHost = game.hostSeatId === game.mySeatId
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  const hostAway = useSteady(live.connected && !online.includes(game.hostSeatId), 20_000)
  const url = `${location.origin}/g/${game.code}`
  const problem = startProblem(game.mode, game.seats)
  const full = game.seats.length >= MAX_PLAYERS

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Battle Darts', url })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
      }
    } catch {
      // They closed the share sheet.
    }
  }

  const player = (s: Seat) => (
    <li key={s.id}>
      <span className={online.includes(s.id) ? 'dot on' : 'dot'} aria-hidden="true" />
      <span className="grow">
        {s.name}
        {s.id === game.mySeatId && ' (you)'}
        {s.id === game.hostSeatId && <small> Host</small>}
        {!online.includes(s.id) && <small> Offline</small>}
      </span>
      {game.mode === 'teams' && (isHost || s.id === game.mySeatId) && (
        <button
          className="small"
          disabled={busy}
          aria-label={`Move ${s.name} to team ${s.team === 0 ? 2 : 1}`}
          onClick={() => send({ type: 'set_team', seatId: s.id, team: s.team === 0 ? 1 : 0 })}
        >
          To team {s.team === 0 ? 2 : 1}
        </button>
      )}
      {isHost && s.id !== game.mySeatId && (
        <SureButton label="Remove" sure="Tap to remove" disabled={busy} onSure={() => send({ type: 'remove', seatId: s.id })} />
      )}
    </li>
  )

  return (
    <main className="lobby">
      <header className="bar">
        <button className="plain" onClick={goHome}>
          Home
        </button>
        <button className="plain" onClick={() => setRules(true)}>
          How to play
        </button>
      </header>
      <div className="invite">
        <QR url={url} />
        <div>
          <p className="big-code">{game.code}</p>
          <p className="quiet">{full ? 'All four players are in.' : 'Scan to join. No account needed.'}</p>
          <button className="small" onClick={share}>
            {copied ? 'Link copied' : 'Share link'}
          </button>
        </div>
      </div>

      <div className="side-by-side" role="group" aria-label="Game type">
        {(['solo', 'teams'] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={game.mode === mode}
            disabled={!isHost || busy}
            onClick={() => send({ type: 'set_mode', mode })}
          >
            {mode === 'solo' ? 'Every player for themselves' : 'Two teams of two'}
          </button>
        ))}
      </div>

      {game.mode === 'solo' ? (
        <ul className="players">{game.seats.map(player)}</ul>
      ) : (
        [0, 1].map((team) => (
          <section key={team}>
            <h2>Team {team + 1}</h2>
            <ul className="players">
              {game.seats.filter((s) => s.team === team).map(player)}
              {!game.seats.some((s) => s.team === team) && <li className="quiet">Nobody yet</li>}
            </ul>
          </section>
        ))
      )}

      <Notice onClose={clear}>{error}</Notice>
      {isHost && me && !me.user && (
        <section>
          <p>Sign in to start the game.</p>
          <SignIn done={refresh} />
        </section>
      )}
      {isHost ? (
        <div className="foot">
          {problem && <p className="quiet">{problem}</p>}
          <button className="primary" disabled={busy || !!problem || !me?.user} onClick={() => send({ type: 'start' })}>
            Deal the numbers and start
          </button>
        </div>
      ) : (
        <div className="foot">
          <p className="quiet">Waiting for {host?.name} to start the game.</p>
          {hostAway && me?.user && (
            <button onClick={() => send({ type: 'claim_host' })}>{host?.name} has gone. Take over as host</button>
          )}
          <SureButton
            label="Leave game"
            sure="Tap again to leave"
            disabled={busy}
            onSure={() => void send({ type: 'remove', seatId: game.mySeatId! }).then(goHome)}
          />
        </div>
      )}
      {!live.connected && <p className="offline">Reconnecting…</p>}
      {rules && (
        <Sheet title="How to play" onClose={() => setRules(false)}>
          <Rules />
        </Sheet>
      )}
    </main>
  )
}
