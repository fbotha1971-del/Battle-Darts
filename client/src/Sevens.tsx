import { useState } from 'react'
import { DARTS_PER_TURN, type GameView } from '../../shared/game.ts'
import { LAST_NUMBER, numberIn, pointsFor, type Go, type Hit, type Penalty } from '../../shared/sevens.ts'
import { HIT_NAME, SideHead, TakeBack, WinnerScreen, type ScoreboardProps as Props } from './Scoreboard.tsx'
import { useUnsaved } from './update.ts'

const PENALTY_NAME: Record<Penalty, string> = { halved: 'Halved', wiped: 'All gone', lost: 'No 7' }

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
  const next = nextSeatIds.length > 0 && `Still to throw: ${nextSeatIds.map((id) => nameOf(game, id)).join(', ')}.`
  const notes = [standing(game), next].filter(Boolean)
  return (
    <div className="status win">
      <h1>{mine ? `You go for ${number}` : `${nameOf(game, game.throwerSeatId)} goes for ${number}`}</h1>
      <p className="stake">{stake(game)}</p>
      {notes.length > 0 && <p>{notes.join(' ')}</p>}
    </div>
  )
}

/** What happens on this number. Both sides read it, so it doesn't say "you". */
function stake(game: GameView) {
  const { number } = game.sevens!
  if (number === 3) return 'No 3: the score halves.'
  if (number === 5) return 'No 5: all points are lost.'
  if (number === 6) return 'All darts in the 6 count double.'
  if (number === 7) return 'No 7: the game is lost.'
  return `All darts in the ${number} count.`
}

/** How this number has gone so far, when that matters. */
function standing(game: GameView) {
  const { cards, round, number } = game.sevens!
  if (![3, 5, 7].includes(number)) return null
  const go = (up: boolean) => cards.find((c) => (c.sideId === game.turnSideId) === up)!.goes[round - 1]
  if (go(true)?.hit) return `The ${number} is safe.`
  if (number !== LAST_NUMBER) return null
  if (go(false)) return go(false)!.hit ? 'The other side has its 7.' : 'The other side missed.'
  return round > LAST_NUMBER ? 'Both sides missed, so both go again.' : 'If both sides miss, both go again.'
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
          {hits.length === 0 ? `No ${number}, next` : 'Finish round'}
        </button>
        <p className="quiet" aria-live="polite">
          {hits.length === 0
            ? `Tap once for each dart that hits the ${number}.`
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
    return <SideHead game={game} sideId={card.sideId} total={card.total + (up ? fresh : 0)} note={lost ? 'No 7, lost' : undefined} />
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
      <p>One player against one, or two teams of 2, 3 or 4. Everyone goes for 1, then 2, and so on up to 7. Most points wins.</p>
      <ul>
        <li>Everyone in the first side throws three darts at the 1, then everyone in the other side. Then both go for 2.</li>
        <li>Only darts in the number you are going for count. A single 4 scores 4, a double 8 and a treble 12.</li>
        <li>3: if nobody in your side hits it, your total halves. Half a point is rounded up.</li>
        <li>5: if nobody in your side hits it, you lose all your points.</li>
        <li>6: everything you score on it counts double.</li>
        <li>7: if nobody in your side hits it and the other side does, you lose, whatever your score.</li>
        <li>If both sides miss the 7, both go for it again, until at least one hits it.</li>
        <li>If both sides hit the 7, the most points wins. The same score is a tie.</li>
      </ul>
    </div>
  )
}
