import { useEffect, useState } from 'react'
import type { Me, Snapshot } from '../../shared/api.ts'
import { GAME_NAME, GAMES, isScoreboard, maxPlayers, startProblem, typedPartner, type Seat } from '../../shared/game.ts'
import { api, messageOf, useAct, useSteady, useWakeLock, type Live } from './api.ts'
import { SignIn } from './Home.tsx'
import { canStart, isUnlocked } from '../../shared/pricing.ts'
import { PaySheet } from './Pay.tsx'
import { QR } from './Share.tsx'
import { Notice, Rules, Sheet, SureButton } from './ui.tsx'
import { InviteToWatch } from './Watch.tsx'

export function JoinForm({ snap, me, joined, watch, goHome }: {
  snap: Snapshot
  me: Me | null
  joined: () => void
  watch: () => void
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
      : game.seats.length >= maxPlayers(game.game)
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
        {game.seats.map((s) => s.name).join(', ')} {game.seats.length === 1 ? 'is' : 'are'} in {GAME_NAME[game.game]} game {game.code}.
      </p>
      {closed ? (
        <>
          <Notice>{closed}</Notice>
          <button className="primary" onClick={watch}>
            Watch the game
          </button>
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
  const [inviting, setInviting] = useState(false)
  const [paying, setPaying] = useState(false)
  // The last game may have used up a free one.
  useEffect(() => void refresh(), [refresh])
  const access = me?.access
  const isHost = game.hostSeatId === game.mySeatId
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  const mySeat = game.seats.find((s) => s.id === game.mySeatId)!
  const hostAway = useSteady(live.connected && !online.includes(game.hostSeatId), 20_000)
  const url = `${location.origin}/g/${game.code}`
  const problem = startProblem(game)
  const full = game.seats.length >= maxPlayers(game.game)

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: GAME_NAME[game.game], url })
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
        {s.phoneless ? <small> No phone</small> : !online.includes(s.id) && <small> Offline</small>}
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
      {s.id !== game.mySeatId && (isHost || typedPartner(game, mySeat, s)) && (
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
        <QR url={url} label="QR code to join this game" />
        <div>
          <p className="big-code">{game.code}</p>
          <p className="quiet">{full ? `All ${game.seats.length} players are in.` : 'Scan to join. No account needed.'}</p>
          <button className="small" onClick={share}>
            {copied ? 'Link copied' : 'Share link'}
          </button>
          <button className="plain" onClick={() => setInviting(true)}>
            Invite to watch
          </button>
        </div>
      </div>

      <div className="side-by-side games-choice" role="group" aria-label="Game">
        {GAMES.map((name) => (
          <button
            key={name}
            aria-pressed={game.game === name}
            disabled={!isHost || busy}
            onClick={() => send({ type: 'set_game', game: name })}
          >
            {GAME_NAME[name]}
          </button>
        ))}
      </div>
      {game.game === 'killer' && (
        <div className="choice">
          <div className="side-by-side" role="group" aria-label="Level">
            {(['easy', 'pro'] as const).map((level) => (
              <button
                key={level}
                aria-pressed={game.level === level}
                disabled={!isHost || busy}
                onClick={() => send({ type: 'set_level', level })}
              >
                {level === 'easy' ? 'Easy' : 'Pro'}
              </button>
            ))}
          </div>
          <p className="quiet">
            {game.level === 'easy'
              ? 'All doubles and trebles count. No double needed to start.'
              : 'Open the game with a double. Only 10 and up count.'}
          </p>
        </div>
      )}
      <div className="side-by-side" role="group" aria-label="Players or teams">
        {(['solo', 'teams'] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={game.mode === mode}
            disabled={!isHost || busy}
            onClick={() => send({ type: 'set_mode', mode })}
          >
            {isScoreboard(game.game)
              ? mode === 'solo' ? 'One against one' : 'Two teams'
              : mode === 'solo' ? 'Every player for themselves' : 'Two teams of two'}
          </button>
        ))}
      </div>

      {game.game === 'battle' && game.mode === 'teams' && (
        <p className="quiet">One phone per team is enough.</p>
      )}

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
            {game.game === 'battle' && mySeat.team === team && !full &&
              game.seats.filter((s) => s.team === team).length < 2 && (
                <AddPlayer
                  label="Type in your partner's name"
                  hint="You enter their darts on this phone. If they have a phone, they can scan the code instead."
                  busy={busy}
                  add={(name) => send({ type: 'add_player', name })}
                />
              )}
          </section>
        ))
      )}

      {isHost && isScoreboard(game.game) && !full && (game.mode === 'teams' || game.seats.length < 2) && (
        <AddPlayer
          label="Add a player without a phone"
          hint="You mark the scoreboard for them."
          busy={busy}
          add={(name) => send({ type: 'add_player', name })}
        />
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
          {access && !canStart(access, game.game) ? (
            <>
              <p className="quiet">Your free games are used up. Unlock {GAME_NAME[game.game]} to start it.</p>
              <button className="primary" onClick={() => setPaying(true)}>
                Unlock {GAME_NAME[game.game]}
              </button>
            </>
          ) : (
            <>
              {access && !isUnlocked(access, game.game) && (
                <p className="quiet">
                  {access.freeLeft === 1 ? 'This is your last free game.' : `Starting uses 1 of your ${access.freeLeft} free games.`}
                </p>
              )}
              <button className="primary" disabled={busy || !!problem || !me?.user} onClick={() => send({ type: 'start' })}>
                {isScoreboard(game.game) ? `Start ${GAME_NAME[game.game]}` : 'Deal the numbers and start'}
              </button>
            </>
          )}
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
      {paying && access && <PaySheet access={access} game={game.game} code={game.code} onClose={() => setPaying(false)} />}
      {inviting && <InviteToWatch game={game} onClose={() => setInviting(false)} />}
      {rules && (
        <Sheet title="How to play" onClose={() => setRules(false)}>
          <Rules game={game} />
        </Sheet>
      )}
    </main>
  )
}

/** Types in someone who plays without a phone of their own. */
function AddPlayer({ label, hint, busy, add }: {
  label: string
  hint: string
  busy: boolean
  add: (name: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        void add(name).then(() => setName(''))
      }}
    >
      <label>
        {label}
        <span className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={16} autoComplete="off" />
          <button disabled={busy || !name.trim()}>Add</button>
        </span>
        <small>{hint}</small>
      </label>
    </form>
  )
}
