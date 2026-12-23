import { useState } from 'react'
import { NUMBERS_PER_SIDE, type GameView, type SideView } from '../../shared/game.ts'
import { useGame, useWakeLock } from './api.ts'
import { KillerPlay } from './Killer.tsx'
import { KricketPlay } from './Kricket.tsx'
import { GAME_NAME } from './Lobby.tsx'
import { Log } from './Play.tsx'
import { SendButtons } from './Share.tsx'
import { NoGame, Rules, Sheet } from './ui.tsx'
import { X01Play } from './X01.tsx'

/** The live score cards for someone who isn't playing. Nothing here can change the game. */
export function Watch({ code, goHome }: { code: string; goHome: () => void }) {
  useWakeLock()
  const live = useGame(code, true)
  const [rules, setRules] = useState(false)
  if (live.missing) return <NoGame code={code} goHome={goHome} />
  if (!live.snap) return <main className="narrow quiet">Opening game {code}…</main>

  const { game } = live.snap
  // The view has no seat in it, so the game screens show no way to make a move.
  const props = { game, isHost: false, me: null, busy: true, send: async () => {}, goHome }
  return (
    <main className="play">
      <header className="bar">
        <span className="game-code">Live: {GAME_NAME[game.game]}</span>
        <button className="plain" onClick={() => setRules(true)}>
          How to play
        </button>
      </header>
      {game.phase === 'lobby' ? (
        <Waiting game={game} />
      ) : (
        <>
          {game.killer ? (
            <KillerPlay {...props} />
          ) : game.x01 ? (
            <X01Play {...props} />
          ) : game.kricket ? (
            <KricketPlay {...props} />
          ) : (
            <BattleCards game={game} />
          )}
          <Log game={game} />
        </>
      )}
      {!live.connected && <p className="offline">Reconnecting…</p>}
      {rules && (
        <Sheet title="How to play" onClose={() => setRules(false)}>
          <Rules game={game} />
        </Sheet>
      )}
    </main>
  )
}

function Waiting({ game }: { game: GameView }) {
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  return (
    <>
      <div className="status">
        <h1>Not started yet</h1>
        <p>The score cards show here as soon as {host?.name} starts the game.</p>
      </div>
      <ul className="players">
        {game.seats.map((s) => (
          <li key={s.id}>
            <span className="grow">{s.name}</span>
            {game.mode === 'teams' && <small>Team {s.team + 1}</small>}
          </li>
        ))}
      </ul>
    </>
  )
}

function BattleCards({ game }: { game: GameView }) {
  return (
    <>
      <div className="status">
        <BattleStatus game={game} />
      </div>
      <ul className="cards">
        {game.sides.map((s) => (
          <BattleCard key={s.id} side={s} up={s.id === game.turnSideId} />
        ))}
      </ul>
      {game.phase !== 'over' && (
        <p className="quiet">
          A hit knocks out a number someone was hiding. A miss closes a number nobody had. Numbers still in play stay secret.
        </p>
      )}
    </>
  )
}

function BattleStatus({ game }: { game: GameView }) {
  const side = (id: string | null) => game.sides.find((s) => s.id === id)
  const thrower = side(game.turnSideId)?.name
  if (game.phase === 'over') {
    const winner = side(game.winnerId)
    return <h1>{winner ? `${winner.name} ${winner.seatIds.length > 1 ? 'win' : 'wins'}` : 'Game over'}</h1>
  }
  if (game.phase === 'confirming') {
    return (
      <>
        <h1>{thrower} hit something</h1>
        <p>Waiting for {game.pending!.waitingFor.map((id) => side(id)?.name).join(' and ')} to confirm.</p>
      </>
    )
  }
  if (game.phase === 'disputed') {
    return (
      <>
        <h1>Darts disputed</h1>
        <p>
          {thrower} and {side(game.pending!.disputedBy)?.name} are sorting it out.
        </p>
      </>
    )
  }
  return <h1>{game.seats.find((s) => s.id === game.throwerSeatId)?.name} to throw</h1>
}

function BattleCard({ side, up }: { side: SideView; up: boolean }) {
  const { hits, misses, lost } = side.card!
  const gone = NUMBERS_PER_SIDE - side.left
  // The end of the game shows everyone's numbers, here as on the players' phones.
  const standing = side.reveal?.numbers.filter((n) => !lost.includes(n))
  return (
    <li className={`${up ? 'up' : ''} ${side.out ? 'out' : ''}`}>
      <span className="side-name">{side.name}</span>
      <small>{side.out ? 'Out' : `${side.left} of ${NUMBERS_PER_SIDE} numbers left`}</small>
      {/* Knocked-out numbers come first, so the order says nothing about the hidden ones. */}
      <ol className="secret" aria-label="Secret numbers">
        {Array.from({ length: NUMBERS_PER_SIDE }, (_, i) => (
          <li key={i} className={i < gone ? 'gone' : standing ? 'standing' : ''}>
            {i < gone ? (lost[i] ?? '✕') : (standing?.[i - gone] ?? '?')}
            <span className="sr">{i < gone ? ' knocked out' : standing ? ' never found' : ' still hidden'}</span>
          </li>
        ))}
      </ol>
      <dl>
        <div>
          <dt>Hits</dt>
          <dd>{hits}</dd>
        </div>
        <div>
          <dt>Misses</dt>
          <dd>{misses}</dd>
        </div>
      </dl>
    </li>
  )
}

/** Sends the spectator link from inside a game. */
export function InviteToWatch({ game, onClose }: { game: GameView; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}/w/${game.code}`
  const names = game.sides.length ? game.sides.map((s) => s.name) : game.seats.map((s) => s.name)
  const text = `Watch our ${GAME_NAME[game.game]} game live${names.length > 1 ? `: ${names.join(' against ')}` : ''}.`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // Blocked by the browser. The link is on screen to copy by hand.
    }
  }
  return (
    <Sheet title="Invite people to watch" onClose={onClose}>
      <p>
        They see the score cards live and can't change anything.
        {game.game === 'battle' && ' The secret numbers stay hidden: they only see hits and misses.'}
      </p>
      <SendButtons subject={`Watch our ${GAME_NAME[game.game]} game`} text={text} url={url} />
      <button onClick={() => void copy()}>{copied ? 'Link copied' : 'Copy the link'}</button>
      <p className="quiet link">{url}</p>
    </Sheet>
  )
}
