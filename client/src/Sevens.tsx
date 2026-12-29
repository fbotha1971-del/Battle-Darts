import { useState } from 'react'
import { DARTS_PER_TURN, type GameView } from '../../shared/game.ts'
import { LAST_NUMBER, numberIn, pointsFor, type Go, type Hit, type Penalty } from '../../shared/sevens.ts'
import { HIT_NAME, SideHead, TakeBack, WinnerScreen, type ScoreboardProps as Props } from './Scoreboard.tsx'
import { useUnsaved } from './update.ts'

const PENALTY_NAME: Record<Penalty, string> = { halved: 'Halved', wiped: 'Lost all', lost: 'Missed' }

const nameOf = (game: GameView, seatId: string | null) => game.seats.find((s) => s.id === seatId)?.name ?? ''

export function SevensPlay(props: Props) {
  const { game } = props
  if (game.phase === 'over') return <Result {...props} />
  if (game.sevens!.marking) return <Marking key={game.turn} {...props} />
  return (
    <>
      <Heading game={game} />
      <Scores game={game} />
      <TakeBack {...props} />
    </>
  )
}

/** The banner on top: who throws, and what happens on this number. */
function Heading({ game }: { game: GameView }) {
  const { number, nextSeatIds } = game.sevens!
  const mine = game.throwerSeatId === game.mySeatId
  return (
    <div className="status win">
      <h1>{mine ? `You throw at ${number}` : `${nameOf(game, game.throwerSeatId)} throws at ${number}`}</h1>
      <p className="stake">{explain(game)}</p>
      {nextSeatIds.length > 0 && <p>Next to throw: {nextSeatIds.map((id) => nameOf(game, id)).join(', ')}.</p>}
    </div>
  )
}

/** What this number does, in full sentences and by name, because both sides read it. */
function explain(game: GameView) {
  const { cards, round, number } = game.sevens!
  if (number === 6) return 'Every dart that hits the 6 scores double points.'
  if (![3, 5, 7].includes(number)) return `Every dart that hits the ${number} scores points. Other numbers don't count.`

  const teams = game.mode === 'teams'
  const mine = !teams && game.turnSideId === game.mySideId
  const side = game.sides.find((s) => s.id === game.turnSideId)!.name
  const other = game.sides.find((s) => s.id !== game.turnSideId)!.name
  const go = (up: boolean) => cards.find((c) => (c.sideId === game.turnSideId) === up)!.goes[round - 1]
  if (go(true)?.hit) return `${side} already hit the ${number}, so nothing is lost. More hits add points.`

  const miss = mine ? `If you miss the ${number}, you` : teams ? `If nobody in ${side} hits the ${number}, they` : `If ${side} misses the ${number}, they`
  if (number === 3) return `${miss} lose half ${mine ? 'your' : 'their'} points.`
  if (number === 5) return `${miss} lose all ${mine ? 'your' : 'their'} points.`
  if (go(false)?.hit) return `${other} hit the 7. ${miss} lose the game.`
  if (go(false)) return `${other} missed the 7. Hit it now to win the game.`
  if (round > LAST_NUMBER) return 'Nobody hit the 7, so both sides throw at it again.'
  return `${miss} lose the game, unless ${other} misses it too.`
}

function Marking(props: Props) {
  const { game, busy, send } = props
  const { number, draft } = game.sevens!
  const [hits, setHits] = useState<Hit[]>(draft ?? [])
  useUnsaved(hits.length > 0)
  const full = hits.length === DARTS_PER_TURN
  const points = pointsFor(number, hits)

  return (
    <>
      <Heading game={game} />
      <Scores game={game} fresh={points} />
      <div className="round">
        <div className="thirds" role="group" aria-label="Darts that hit">
          {([1, 2, 3] as const).map((hit) => (
            <button key={hit} disabled={full} onClick={() => setHits([...hits, hit])}>
              {HIT_NAME[hit]} <b>{pointsFor(number, [hit])}</b>
            </button>
          ))}
        </div>
        <button disabled={hits.length === 0} onClick={() => setHits(hits.slice(0, -1))}>
          Undo
        </button>
        <button className="primary" disabled={busy} onClick={() => send({ type: 'hits', hits })}>
          {hits.length === 0 ? 'No hits' : 'Finish round'}
        </button>
        <p className="quiet" aria-live="polite">
          {hits.length === 0
            ? `Tap a button for each dart that hit the ${number}.`
            : `${hits.map((hit) => HIT_NAME[hit]).join(' + ')}: ${points} ${points === 1 ? 'point' : 'points'}.`}
        </p>
      </div>
      <TakeBack {...props} />
    </>
  )
}

function Scores({ game, fresh = 0 }: {
  game: GameView
  /** Points entered this round and not sent yet. */
  fresh?: number
}) {
  const { cards, round } = game.sevens!
  const over = game.phase === 'over'
  // Throwing for the 7 again takes the place of the go that both sides missed.
  const rows = [1, 2, 3, 4, 5, 6, Math.max(LAST_NUMBER, round)]

  const head = (i: 0 | 1) => {
    const card = cards[i]!
    const up = card.sideId === game.turnSideId
    const lost = over && card.goes[round - 1]?.penalty === 'lost'
    return <SideHead game={game} sideId={card.sideId} total={card.total + (up ? fresh : 0)} note={lost ? 'Missed the 7' : undefined} />
  }
  const cell = (i: 0 | 1, n: number) => {
    const card = cards[i]!
    const up = card.sideId === game.turnSideId
    const adding = up && n === round ? fresh : 0
    const go: Go | undefined = card.goes[n - 1]
    return (
      <td className={up ? 'up' : ''}>
        {(go || adding > 0) && (
          <span className="visit">
            {go?.penalty ? (
              <span className="bust">{PENALTY_NAME[go.penalty]}</span>
            ) : (
              <span className={adding ? 'fresh' : 'scored'}>{(go?.scored ?? 0) + adding}</span>
            )}
            <span className="sr"> makes </span>
            <span className="rest">{(go?.total ?? card.total) + adding}</span>
          </span>
        )}
      </td>
    )
  }

  return (
    <table className="scoreboard sevens">
      <thead>
        <tr>
          {head(0)}
          <td className="mid" />
          {head(1)}
        </tr>
      </thead>
      <tbody>
        {rows.map((n) => (
          <tr key={n} className={!over && n === round ? 'target' : ''}>
            {cell(0, n)}
            <th scope="row" className="mid">
              {numberIn(n)}
            </th>
            {cell(1, n)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Result(props: Props) {
  const { game } = props
  const { cards, result, round } = game.sevens!
  const winner = cards.find((c) => c.sideId === game.winnerId)
  const other = cards.find((c) => c !== winner)!
  const loser = game.sides.find((s) => s.id === other.sideId)!.name
  const how =
    result === null
      ? 'The other side left the game.'
      : result === 'tied'
        ? `Both sides finished on ${cards[0]!.total}.`
        : other.goes[round - 1]!.hit
          ? `${winner!.total} points against ${other.total}.`
          : `${loser} missed the 7.`
  return (
    <WinnerScreen {...props} how={how}>
      <Scores game={game} />
    </WinnerScreen>
  )
}

export function SevensRules() {
  return (
    <div className="rules">
      <p>
        One player against one, or two teams of 2, 3 or 4. You throw at the 1 first, then the 2, and so on up to the 7. Only
        the number you are on counts.
      </p>
      <ul>
        <li>Everyone gets three darts at each number. One side finishes the number, then the other side throws at it.</li>
        <li>A double counts twice and a treble three times. On the 4, a single is 4 points, a double 8 and a treble 12.</li>
        <li>
          <strong>1, 2 and 4:</strong> just score as many points as you can.
        </li>
        <li>
          <strong>3:</strong> miss it with all your darts and you lose half your points. Half a point is rounded up.
        </li>
        <li>
          <strong>5:</strong> miss it with all your darts and you lose all your points.
        </li>
        <li>
          <strong>6:</strong> every hit scores double points, so a single 6 is worth 12.
        </li>
        <li>
          <strong>7:</strong> miss it with all your darts and you lose the game, even if you have more points. If both sides
          miss, both throw at the 7 again.
        </li>
        <li>In a team, one hit by any player is enough to be safe on the 3, 5 or 7.</li>
        <li>If both sides hit the 7, the side with the most points wins. The same points is a tie.</li>
        <li>The app draws who starts your first game. After that, the side that went second starts the next one, whichever game it is.</li>
      </ul>
    </div>
  )
}
