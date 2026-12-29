import { useEffect, useState } from 'react'
import type { Me, Snapshot } from '../../shared/api.ts'
import { closedBy, DARTS_PER_TURN, type Action, type GameEvent, type GameView } from '../../shared/game.ts'
import { useAct, useSteady, useWakeLock, type Live } from './api.ts'
import { Board, dartLabel, dartWords, type PlacedDart } from './Board.tsx'
import { KillerPlay, ROW_NAME } from './Killer.tsx'
import { KricketPlay } from './Kricket.tsx'
import { SevensPlay } from './Sevens.tsx'
import { useUnsaved } from './update.ts'
import { X01Play } from './X01.tsx'
import { Key, Notice, Pips, Rules, Sheet, SureButton } from './ui.tsx'
import { InviteToWatch } from './Watch.tsx'

const list = (items: (string | number)[]) =>
  items.length < 2 ? String(items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

const nameOf = (game: GameView, sideId: string | null) => game.sides.find((s) => s.id === sideId)?.name ?? ''
const isPair = (game: GameView, sideId: string | null) =>
  (game.sides.find((s) => s.id === sideId)?.seatIds.length ?? 1) > 1

function eventText(game: GameView, e: GameEvent): string {
  const me = game.mySideId
  const actor = e.sideId === me ? (isPair(game, me) ? 'Your team' : 'You') : nameOf(game, e.sideId)
  const owner = nameOf(game, e.targetId)
  switch (e.kind) {
    case 'started':
      return e.sideId === me ? 'You throw first.' : `First to throw: ${actor}.`
    case 'closed':
      return e.number ? `${actor} closed ${e.number}. Nobody had it.` : `${actor} closed a number nobody had.`
    case 'knockout':
      if (e.targetId === me) return `${actor} knocked out your ${e.number}.`
      return e.number ? `${actor} knocked out ${owner}'s ${e.number}.` : `${actor} knocked out one of ${owner}'s numbers.`
    case 'own':
      if (e.sideId === me) return `${actor} closed your own ${e.number} and lost it.`
      return `${actor} closed one of their own numbers${e.number ? `, ${e.number},` : ''} and lost it.`
    case 'nothing':
      return `${actor} closed nothing new.`
    case 'voided':
      return `${actor}: turn cancelled by agreement.`
    case 'skipped':
      return `${(game.sevens && e.name) || actor}: turn skipped by the host.`
    case 'host_confirmed':
      return `The host confirmed a hit for ${e.targetId === me ? 'you' : owner}.`
    case 'left':
      return `${e.name} left the game.`
    case 'out':
      if (e.targetId === me) return isPair(game, me) ? 'Your team is out.' : 'You are out.'
      return `${owner} ${isPair(game, e.targetId) ? 'are' : 'is'} out.`
    case 'won':
      if (!e.sideId) return 'Nobody is left standing.'
      return `${actor} won.`
    case 'penalty': {
      const missed = `${actor} missed the ${e.target}`
      if (e.penalty === 'halved') return `${missed} and lost half their points. ${e.number} left.`
      return e.penalty === 'wiped' ? `${missed} and lost all points.` : `${missed}.`
    }
    case 'replay':
      return 'Nobody hit the 7. Both sides throw at it again.'
    case 'tied':
      if (game.sevens) return 'Both finished on the same score. It\'s a tie.'
      return 'All out for the same runs. It\'s a tie.'
    case 'innings':
      return `${e.targetId === me ? (isPair(game, me) ? 'Your team is' : 'You are') : `${owner} ${game.mode === 'solo' ? 'is' : 'are'}`} all out for ${e.number}. The sides swap.`
    case 'undone':
      return `${actor}: last round taken back to change it.`
    case 'round': {
      if (e.target) return e.number ? `${e.name} scored ${e.number} on ${e.target}.` : `${e.name} missed the ${e.target}.`
      if (e.wickets) return e.wickets.length ? `${actor} bowled ${list(e.wickets)}.` : `${actor} took no wickets.`
      if (game.kricket) return `${actor} scored ${e.number} ${e.number === 1 ? 'run' : 'runs'}.`
      if (e.bust) return `${actor} went bust and stayed on ${e.left}.`
      if (e.left !== undefined) return `${actor} scored ${e.number}, ${e.left} left.`
      if (e.shanghai) return `${actor} hit a Shanghai!`
      const did = [
        e.rows?.length ? `opened ${list(e.rows.map((r) => ROW_NAME[r]))}` : '',
        e.number ? `scored ${e.number}` : '',
      ].filter(Boolean)
      return did.length ? `${actor} ${did.join(' and ')}.` : `${actor} didn't open or score anything.`
    }
  }
}

export function Play({ live, snap, me, goHome }: { live: Live; snap: Snapshot; me: Me | null; goHome: () => void }) {
  useWakeLock()
  const { game, online } = snap
  const { send, busy, error, clear } = useAct(game.code, snap.version)
  const [menu, setMenu] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [hidden, setHidden] = useState(false)

  const scoreboard = game.killer ?? game.x01 ?? game.kricket ?? game.sevens
  const isHost = game.hostSeatId === game.mySeatId
  const myTurn = game.turnSideId !== null && game.turnSideId === game.mySideId
  const phoneless = game.seats.find((s) => s.id === game.throwerSeatId)?.phoneless
  const toConfirm = game.pending?.hits.some((h) => h.ownerId === game.mySideId && !h.confirmed) ?? false
  const needsMe =
    (game.phase === 'throwing' && (game.throwerSeatId === game.mySeatId || (myTurn && phoneless))) ||
    scoreboard?.marking || (game.phase === 'confirming' && toConfirm)
  useEffect(() => {
    if (needsMe) navigator.vibrate?.(120)
  }, [needsMe])
  // Bring the new status into view, since the last tap may have been lower down.
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React rejects.
    scrollTo(0, 0)
  }, [game.turn, game.phase])

  // Whoever the game is waiting for, so the host can move it on.
  const waitingIds =
    game.phase === 'confirming' ? game.pending!.waitingFor : game.phase === 'over' ? [] : [game.turnSideId!]
  const waitingFor = game.sides.filter((s) => waitingIds.includes(s.id))
  const waitingAway = useSteady(
    live.connected && !scoreboard?.marking && waitingFor.some((s) => !s.seatIds.some((id) => online.includes(id))),
    15_000,
  )
  const hostAway = useSteady(live.connected && !online.includes(game.hostSeatId), 20_000)
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  const skipLabel =
    game.phase === 'confirming'
      ? `Confirm the hit for ${list(waitingFor.map((s) => s.name))}`
      : `Skip this turn for ${list(waitingFor.map((s) => s.name))}`

  const marks = hidden ? {} : game.marks
  const throwing = game.phase === 'throwing' && myTurn

  return (
    <main className="play">
      <header className="bar">
        <span className="game-code">{game.code}</span>
        <span>
          {!scoreboard && (
            <button className="plain" aria-pressed={hidden} onClick={() => setHidden(!hidden)}>
              {hidden ? 'Show numbers' : 'Hide numbers'}
            </button>
          )}
          <button className="plain" aria-label="Invite people to watch" onClick={() => setInviting(true)}>
            Share
          </button>
          <button className="plain" onClick={() => setMenu(true)}>
            Menu
          </button>
        </span>
      </header>

      {!scoreboard && (
        <ol className="sides">
          {game.sides.map((s) => {
            const away = !s.seatIds.some((id) => online.includes(id))
            return (
              <li key={s.id} className={`${s.id === game.turnSideId ? 'up' : ''} ${s.out ? 'out' : ''}`}>
                <span className="side-name">{s.name}</span>
                <Pips left={s.left} />
                <small>{s.out ? 'Out' : s.id === game.mySideId ? 'You' : away ? 'Offline' : `${s.left} left`}</small>
              </li>
            )
          })}
        </ol>
      )}

      <Notice onClose={clear}>{error}</Notice>

      {game.killer ? (
        <KillerPlay game={game} isHost={isHost} me={me} busy={busy} send={send} goHome={goHome} />
      ) : game.x01 ? (
        <X01Play game={game} isHost={isHost} me={me} busy={busy} send={send} goHome={goHome} />
      ) : game.kricket ? (
        <KricketPlay game={game} isHost={isHost} me={me} busy={busy} send={send} goHome={goHome} />
      ) : game.sevens ? (
        <SevensPlay game={game} isHost={isHost} me={me} busy={busy} send={send} goHome={goHome} />
      ) : game.phase === 'over' ? (
        <GameOver game={game} isHost={isHost} me={me} busy={busy} send={send} goHome={goHome} />
      ) : throwing ? (
        <Entry key={`${game.turn}-${game.phase}`} game={game} hidden={hidden} busy={busy} send={send} />
      ) : (
        <>
          <Status game={game} busy={busy} send={send} />
          <Board marks={marks} />
        </>
      )}

      {isHost && waitingAway && !needsMe && !throwing && (
        <div className="host-help">
          <p>{list(waitingFor.map((s) => s.name))} may have lost signal. If they've gone, move the game on.</p>
          <SureButton label={skipLabel} sure="Tap again to do it" disabled={busy} onSure={() => send({ type: 'host_skip' })} />
        </div>
      )}
      {hostAway && !isHost && (
        <div className="host-help">
          <p>{host?.name}, the host, may have lost signal.</p>
          <SureButton label="Take over as host" sure="Tap again to take over" disabled={busy} onSure={() => send({ type: 'claim_host' })} />
        </div>
      )}

      <Log game={game} />

      {!live.connected && <p className="offline">Reconnecting…</p>}

      {inviting && <InviteToWatch game={game} onClose={() => setInviting(false)} />}
      {menu && (
        <Sheet title={`Game ${game.code}`} onClose={() => setMenu(false)}>
          <ul className="players">
            {game.seats.map((s) => (
              <li key={s.id}>
                <span className={online.includes(s.id) ? 'dot on' : 'dot'} aria-hidden="true" />
                <span className="grow">
                  {s.name}
                  {s.id === game.mySeatId && ' (you)'}
                  {s.id === game.hostSeatId && <small> Host</small>}
                  <small>{s.gone ? ' Left' : s.phoneless ? ' No phone' : online.includes(s.id) ? '' : ' Offline'}</small>
                </span>
                {!s.gone && isHost && s.id !== game.mySeatId && game.phase !== 'over' && (
                  <SureButton
                    label="Remove"
                    sure="Tap to remove"
                    disabled={busy}
                    onSure={() => send({ type: 'remove', seatId: s.id })}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="menu-actions">
            <button className="small" onClick={goHome}>
              Go to the start page
            </button>
            {isHost && game.phase !== 'over' && (
              <SureButton label={skipLabel} sure="Tap again to do it" disabled={busy} onSure={() => send({ type: 'host_skip' })} />
            )}
            {game.phase !== 'over' && (
              <SureButton
                label="Leave the game"
                sure="Tap again to leave for good"
                disabled={busy}
                onSure={() => void send({ type: 'remove', seatId: game.mySeatId! }).then(goHome)}
              />
            )}
          </div>
          <h3>How to play</h3>
          <Rules game={game} />
        </Sheet>
      )}
    </main>
  )
}

export function Log({ game }: { game: GameView }) {
  return (
    <section className="log" aria-live="polite">
      <h2>What happened</h2>
      <ul>
        {game.events
          .slice(-5)
          .reverse()
          .map((e) => (
            <li key={e.id}>{eventText(game, e)}</li>
          ))}
      </ul>
    </section>
  )
}

type Send = (action: Action) => Promise<void>

/** What's going on, and the buttons for whoever has to answer. */
function Status({ game, busy, send }: { game: GameView; busy: boolean; send: Send }) {
  const p = game.pending
  const thrower = nameOf(game, game.turnSideId)
  const myTurn = game.turnSideId === game.mySideId
  const waiting = p ? list(p.waitingFor.map((id) => nameOf(game, id))) : ''

  if (game.phase === 'confirming' && p) {
    const mine = p.hits.filter((h) => h.ownerId === game.mySideId && !h.confirmed)
    if (mine.length > 0) {
      return (
        <div className="status alarm" role="alert">
          <h1>You've been hit</h1>
          {mine.map((h) => (
            <p key={h.number}>
              {thrower} hit your {h.number} with {list(h.darts.map(dartWords))}.
            </p>
          ))}
          <div className="side-by-side">
            <button className="primary" disabled={busy} onClick={() => send({ type: 'confirm' })}>
              Confirm hit
            </button>
            <button disabled={busy} onClick={() => send({ type: 'dispute' })}>
              Dispute darts
            </button>
          </div>
        </div>
      )
    }
    if (myTurn) {
      return (
        <div className="status score">
          <h1>That's a hit!</h1>
          {p.hits.map((h) => (
            <p key={h.number}>
              {h.number} belongs to {nameOf(game, h.ownerId)}.{' '}
              {h.confirmed ? 'Confirmed.' : 'Waiting for them to confirm.'}
            </p>
          ))}
        </div>
      )
    }
    return (
      <div className="status">
        <h1>{thrower} hit something</h1>
        <p>Waiting for {waiting} to confirm.</p>
      </div>
    )
  }

  if (game.phase === 'disputed' && p) {
    const by = nameOf(game, p.disputedBy)
    if (myTurn) {
      return (
        <div className="status alarm" role="alert">
          <h1>Darts disputed</h1>
          <p>
            {p.voidProposed
              ? `Waiting for ${by} to agree to cancel the turn. You can still correct your darts.`
              : `${by} says the darts landed somewhere else. Check the board together.`}
          </p>
          <div className="stack">
            <button className="primary" disabled={busy} onClick={() => send({ type: 'correct' })}>
              Correct my darts
            </button>
            <div className="side-by-side">
              <button disabled={busy} onClick={() => send({ type: 'stand_by' })}>
                Darts are right, ask again
              </button>
              <button disabled={busy || p.voidProposed} onClick={() => send({ type: 'propose_void' })}>
                Offer to cancel the turn
              </button>
            </div>
          </div>
        </div>
      )
    }
    if (p.disputedBy === game.mySideId) {
      return p.voidProposed ? (
        <div className="status alarm" role="alert">
          <h1>Cancel this turn?</h1>
          <p>{thrower} offers to cancel it. Nothing from the turn will count.</p>
          <button className="primary" disabled={busy} onClick={() => send({ type: 'agree_void' })}>
            Agree and cancel the turn
          </button>
          <p className="quiet">If you don't agree, ask {thrower} to correct the darts instead.</p>
        </div>
      ) : (
        <div className="status">
          <h1>You disputed the darts</h1>
          <p>Waiting for {thrower} to correct them.</p>
        </div>
      )
    }
    return (
      <div className="status">
        <h1>Darts disputed</h1>
        <p>
          {thrower} and {by} are sorting it out.
        </p>
      </div>
    )
  }

  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name
  const out = game.sides.find((s) => s.id === game.mySideId)?.out
  return (
    <div className="status">
      <h1>{who} to throw</h1>
      {out && <p>You're out, but you can keep watching.</p>}
    </div>
  )
}

/** Where the thrower enters three darts. */
function Entry({ game, hidden, busy, send }: { game: GameView; hidden: boolean; busy: boolean; send: Send }) {
  const [darts, setDarts] = useState<PlacedDart[]>(() => (game.pending?.darts ?? []).map((d) => ({ ...d, at: null })))
  useUnsaved(darts.length > 0)
  const [pad, setPad] = useState(false)
  const [multiplier, setMultiplier] = useState<1 | 2 | 3>(1)
  const full = darts.length === DARTS_PER_TURN
  const add = (d: PlacedDart) => !full && setDarts([...darts, d])
  const mine = game.throwerSeatId === game.mySeatId
  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name
  const closes = closedBy(darts)
  const own = closes.filter((n) => game.marks[n] === 'own')

  return (
    <>
      <div className="status">
        <h1>{mine ? 'Your throw' : `${who} to throw`}</h1>
        <p>
          {full
            ? 'Check the darts, then finish the turn.'
            : `Tap where ${mine ? 'your' : 'their'} ${['first', 'second', 'third'][darts.length]} dart landed.`}
        </p>
      </div>

      <div className="tray">
        <ol>
          {Array.from({ length: DARTS_PER_TURN }, (_, i) => (
            <li key={i} className={darts[i] ? 'filled' : i === darts.length ? 'next' : ''}>
              {darts[i] ? dartLabel(darts[i]) : `Dart ${i + 1}`}
            </li>
          ))}
        </ol>
        <button className="small" disabled={full} onClick={() => add({ number: 0, multiplier: 1, at: null })}>
          Miss
        </button>
        <button className="small" disabled={darts.length === 0} onClick={() => setDarts(darts.slice(0, -1))}>
          Undo
        </button>
      </div>

      {own.length > 0 && !hidden && (
        <p className="warning" role="alert">
          This closes your own {list(own)}. You'll lose {own.length > 1 ? 'them' : 'it'}, and your opponents will see.
        </p>
      )}

      {pad ? (
        <div className="pad">
          <div className="thirds" role="group" aria-label="Ring">
            {([1, 2, 3] as const).map((m) => (
              <button key={m} aria-pressed={multiplier === m} onClick={() => setMultiplier(m)}>
                {{ 1: 'Single', 2: 'Double', 3: 'Treble' }[m]}
              </button>
            ))}
          </div>
          <div className="numbers">
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                disabled={full}
                className={!hidden && game.marks[n] ? `pad-${game.marks[n]}` : ''}
                onClick={() => {
                  add({ number: n, multiplier, at: null })
                  setMultiplier(1)
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Board marks={hidden ? {} : game.marks} darts={darts} onDart={full ? undefined : add} />
      )}

      <div className={full ? 'foot finish' : 'foot'}>
        <button
          className="primary"
          disabled={!full || busy}
          onClick={() => send({ type: 'submit', darts: darts.map(({ number, multiplier }) => ({ number, multiplier })) })}
        >
          Finish turn
        </button>
      </div>
      <button className="plain center" onClick={() => setPad(!pad)}>
        {pad ? 'Use the dartboard' : 'Use number buttons instead'}
      </button>
    </>
  )
}

function GameOver({ game, isHost, me, busy, send, goHome }: {
  game: GameView
  isHost: boolean
  me: Me | null
  busy: boolean
  send: Send
  goHome: () => void
}) {
  const won = game.winnerId !== null && game.winnerId === game.mySideId
  const pair = isPair(game, game.winnerId)
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  return (
    <>
      <div className={won ? 'status win' : 'status'}>
        <h1>
          {won ? 'Last one standing' : game.winnerId ? `${nameOf(game, game.winnerId)} ${pair ? 'win' : 'wins'}` : 'Game over'}
        </h1>
        {won && <p>You won in {game.turn} turns.</p>}
      </div>
      <Board marks={game.marks} />
      <div className="keys">
        <Key mark="own">Yours</Key>
        <Key mark="closed">Closed</Key>
        <Key mark="taken">Knocked out</Key>
        <Key mark="lost">Lost</Key>
      </div>
      <table className="reveal">
        <caption>Everyone's numbers</caption>
        <tbody>
          {game.sides.map((s) => (
            <tr key={s.id}>
              <th scope="row">{s.name}</th>
              {s.reveal!.numbers.map((n) => (
                <td key={n} className={s.reveal!.lost.includes(n) ? 'gone' : ''}>
                  {n}
                  {s.reveal!.lost.includes(n) && <span className="sr"> knocked out</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="foot">
        {isHost && me?.user ? (
          <button className="primary" disabled={busy} onClick={() => send({ type: 'rematch' })}>
            Set up a rematch
          </button>
        ) : (
          <p className="quiet">
            {isHost ? 'Only a registered member can start a rematch.' : `${host?.name} can set up a rematch.`}
          </p>
        )}
        <button onClick={goHome}>Go to the start page</button>
      </div>
    </>
  )
}
