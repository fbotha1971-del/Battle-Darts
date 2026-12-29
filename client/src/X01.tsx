import { useState } from 'react'
import type { GameView } from '../../shared/game.ts'
import { checkVisit, goesBust } from '../../shared/x01.ts'
import { SideHead, TakeBack, WinnerScreen, type ScoreboardProps as Props } from './Scoreboard.tsx'
import { useUnsaved } from './update.ts'

/** 501 and 301. */
export function X01Play(props: Props) {
  const { game } = props
  if (game.phase === 'over') return <Result {...props} />
  if (game.x01!.marking) return <Scoring key={game.turn} {...props} />
  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name
  return (
    <>
      <div className="status">
        <h1>{who} to throw</h1>
      </div>
      <Countdown game={game} />
      <TakeBack {...props} />
    </>
  )
}

function Scoring(props: Props) {
  const { game, busy, send } = props
  const { left: lefts, draft } = game.x01!
  const left = lefts[game.sides.findIndex((s) => s.id === game.turnSideId)]!
  // A bust entered with the Bust button has no score to correct.
  const [typed, setTyped] = useState(draft && !(draft.bust && draft.score === 0) ? String(draft.score) : '')
  useUnsaved(typed !== '')

  const score = Number(typed)
  const atZero = typed !== '' && score === left && !goesBust(left, score)
  // At zero, the two buttons say whether it was a double.
  const checked = typed === '' ? null : checkVisit({ score, ...(atZero && { double: true }) }, left)
  const problem = typeof checked === 'string' ? checked : null
  const bust = checked !== null && typeof checked !== 'string' && checked.bust
  const mine = game.throwerSeatId === game.mySeatId
  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name

  const hint =
    problem ??
    (checked === null
      ? 'Add up all three darts.'
      : bust
        ? `That's a bust. ${mine ? 'You stay' : `${who} stays`} on ${left}.`
        : `Leaves ${left - score}.`)

  return (
    <>
      <div className="status">
        <h1>{mine ? 'Your throw' : `${who} to throw`}</h1>
        <p>{left} left. Finish on a double.</p>
      </div>
      <Countdown game={game} />
      <form
        className="round entry"
        onSubmit={(e) => {
          e.preventDefault()
          if (checked && !problem && !atZero && !busy) void send({ type: 'visit', score })
        }}
      >
        <label className="round-score">
          Round score
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            placeholder="0"
            value={typed}
            aria-describedby="round-hint"
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        {atZero ? (
          <>
            <p id="round-hint" className="ask" role="alert">
              That's zero. Was the last dart a double?
            </p>
            <div className="answers side-by-side">
              <button type="button" className="primary" disabled={busy} onClick={() => send({ type: 'visit', score, double: true })}>
                Yes, game won
              </button>
              <button type="button" disabled={busy} onClick={() => send({ type: 'visit', score, double: false })}>
                No, bust
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" disabled={busy || typed !== ''} onClick={() => send({ type: 'visit', score: 0, bust: true })}>
              Bust
            </button>
            <button className="primary" disabled={busy || !checked || !!problem}>
              {bust ? 'Bust, next' : 'Finish round'}
            </button>
            <p id="round-hint" className={problem || bust ? '' : 'quiet'}>
              {hint}
            </p>
          </>
        )}
      </form>
      <TakeBack {...props} />
    </>
  )
}

/** What each side scored and had left, with the latest round at the top. */
function Countdown({ game }: { game: GameView }) {
  const { left, visits } = game.x01!
  const columns = game.sides.map((side) => {
    let rest = Number(game.game)
    return visits
      .filter((v) => v.sideId === side.id)
      .map((v) => ({ ...v, rest: (rest -= v.bust ? 0 : v.score) }))
  })
  const rounds = Math.max(...columns.map((c) => c.length))

  const cell = (i: number, round: number) => {
    const visit = columns[i]![round]
    return (
      <td className={game.sides[i]!.id === game.turnSideId ? 'up' : ''}>
        {visit && (
          <span className="visit">
            <span className={visit.bust ? 'bust' : 'scored'}>{visit.bust ? 'Bust' : visit.score}</span>
            <span className="sr"> leaves </span>
            <span className="rest">{visit.rest}</span>
          </span>
        )}
      </td>
    )
  }

  return (
    <table className="scoreboard countdown">
      <thead>
        <tr>
          <SideHead game={game} sideId={game.sides[0]!.id} total={left[0]!} />
          <td className="mid" />
          <SideHead game={game} sideId={game.sides[1]!.id} total={left[1]!} />
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rounds }, (_, i) => rounds - 1 - i).map((round) => (
          <tr key={round}>
            {cell(0, round)}
            <th scope="row" className="mid">
              <span className="sr">Round </span>
              {round + 1}
            </th>
            {cell(1, round)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Result(props: Props) {
  const { x01, winnerId } = props.game
  const last = x01!.visits.at(-1)
  // A side can also win because the other one left.
  const finished = last?.sideId === winnerId && x01!.left.includes(0)
  return (
    <WinnerScreen {...props} how={finished ? `Finished ${last!.score} on a double.` : 'The other side left the game.'}>
      <Countdown game={props.game} />
    </WinnerScreen>
  )
}

export function X01Rules({ start }: { start?: string }) {
  return (
    <div className="rules">
      <p>
        One player against one, or two teams of 2, 3 or 4. Count down from {start ?? '501 or 301'}. First to exactly zero
        wins, and the last dart must be a double.
      </p>
      <ul>
        <li>Throw three darts, type in what they scored together and finish the round. The app takes it off your total.</li>
        <li>You can start scoring with any dart. Only the finish needs a double.</li>
        <li>The inner bull is worth 50 and counts as a double.</li>
        <li>
          Bust: if you go below zero, land on 1, or reach zero without a double, the whole round doesn't count and you stay
          where you were.
        </li>
        <li>The app draws who starts your first game. After that, the side that went second starts the next one, whichever game it is.</li>
        <li>In teams, partners share a total and take turns throwing.</li>
      </ul>
    </div>
  )
}
