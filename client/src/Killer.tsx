import { useState } from 'react'
import type { GameView } from '../../shared/game.ts'
import {
  addRound, checkRound, hitValue, isOpen, MARKS_TO_OPEN, MAX_ROUND_MARKS, ROWS, scoringRows,
  type Card, type Level, type Row, type RoundEntry,
} from '../../shared/killer.ts'
import { useUnsaved } from './update.ts'
import { SideHead, TakeBack, WinnerScreen, type ScoreboardProps as Props } from './Scoreboard.tsx'
import { SureButton } from './ui.tsx'

export const ROW_NAME: Record<Row, string> = {
  ...(Object.fromEntries(ROWS.map((r) => [r, r])) as Record<Row, string>),
  doubles: 'doubles',
  trebles: 'trebles',
  bull: 'the bull',
}
const ROW_SHORT: Partial<Record<Row, string>> = { doubles: 'D', trebles: 'T', bull: 'B' }

export function KillerPlay(props: Props) {
  const { game } = props
  if (game.phase === 'over') return <Result {...props} />
  if (game.killer!.marking) return <Marking key={game.turn} {...props} />
  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name
  return (
    <>
      <div className="status">
        <h1>{who} to throw</h1>
      </div>
      <Scoreboard game={game} cards={game.killer!.cards} />
      <TakeBack {...props} />
    </>
  )
}

function Marking(props: Props) {
  const { game, busy, send } = props
  const { cards, draft } = game.killer!
  const card = cards.find((c) => c.sideId === game.turnSideId)!
  const opponent = cards.find((c) => c !== card)!
  const [started, setStarted] = useState(card.started || (draft?.started ?? false))
  // Taps in order, so that Undo takes off the latest one. A tap marks a number
  // that isn't open yet, and scores points on one that is.
  const [taps, setTaps] = useState<{ row: Row; points: number }[]>(() =>
    ROWS.flatMap((row) => Array.from({ length: draft?.marks[row] ?? 0 }, () => ({ row, points: 0 }))),
  )
  const [typed, setTyped] = useState(draft?.score ? String(draft.score) : '')

  useUnsaved(taps.length > 0 || typed !== '' || started !== card.started)

  const marks: RoundEntry['marks'] = {}
  for (const { row, points } of taps) if (!points) marks[row] = (marks[row] ?? 0) + 1
  const withMarks = addRound(card, { marks, score: 0, started })
  const scoring = scoringRows(withMarks, opponent)
  const tapped = taps.reduce((sum, t) => sum + t.points, 0)
  const score = scoring.length ? Number(typed) + tapped : 0
  const round: RoundEntry = { marks, score, started }
  const problem = checkRound(round, card, opponent)
  const mine = game.throwerSeatId === game.mySeatId
  const who = game.seats.find((s) => s.id === game.throwerSeatId)?.name
  const canTap = started && taps.length < MAX_ROUND_MARKS
  const hit = (row: Row) => setTaps([...taps, { row, points: isOpen(withMarks, row) ? hitValue(row)! : 0 }])
  const type = (value: string) => {
    // What is typed is the whole score, so it takes in any points tapped before.
    setTaps(taps.filter((t) => !t.points))
    setTyped(value.replace(/\D/g, ''))
  }
  const byTap = scoring.filter(hitValue)
  const byHand = scoring.filter((row) => !hitValue(row))
  const hint = [
    byTap.length && `Tap to score: ${byTap.join(', ')}.`,
    byHand.length && `Type points for ${byHand.map((r) => ROW_SHORT[r]).join(', ')}.`,
  ]
  const shanghai = () =>
    send({
      type: 'round',
      // Half-entered marks shouldn't stand in the way of the win.
      round: { ...(typeof problem === 'string' ? { marks: {}, score: 0, started } : round), shanghai: true },
    })
  const finish = () => send({ type: 'round', round })

  return (
    <>
      <div className="status">
        <div className="turn">
          <h1>{mine ? 'Your throw' : `${who} to throw`}</h1>
          <SureButton label="Shanghai!" sure="Tap again to win" disabled={busy} onSure={shanghai} />
        </div>
        <p>
          {started
            ? `Tap ${mine ? 'your' : 'their'} column once for every hit.`
            : `${mine ? 'You need' : `${who} needs`} a double to get in: 10 to 20, or the bull.`}
        </p>
      </div>
      <Scoreboard
        game={game}
        cards={cards.map((c) => (c === card ? { ...withMarks, total: card.total + round.score } : c))}
        fresh={marks}
        onHit={canTap ? hit : undefined}
        scoring={byTap}
      />
      <div className={started ? 'round entry' : 'round'}>
        {started ? (
          <>
            <label className="round-score">
              Round score
              <input
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                placeholder="0"
                value={!scoring.length ? '' : tapped ? String(score) : typed}
                disabled={!scoring.length}
                aria-describedby="round-hint"
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <button disabled={taps.length === 0} onClick={() => setTaps(taps.slice(0, -1))}>
              Undo
            </button>
            <button className="primary" disabled={busy || typeof problem === 'string'} onClick={finish}>
              Finish round
            </button>
            <p id="round-hint" className={typeof problem === 'string' ? '' : 'quiet'}>
              {typeof problem === 'string'
                ? problem
                : scoring.length
                  ? hint.filter(Boolean).join(' ')
                  : 'Open a number to start scoring.'}
            </p>
          </>
        ) : (
          <>
            <button className="primary" onClick={() => setStarted(true)}>
              Hit a double, I'm in
            </button>
            <button disabled={busy} onClick={finish}>
              No double, next
            </button>
          </>
        )}
      </div>
      <TakeBack {...props} />
    </>
  )
}

/** Three places next to each other, with a chalk X for every hit. */
function Chalk({ n, fresh }: { n: number; fresh: number }) {
  return (
    <svg viewBox="0 0 84 28" className="chalk" aria-hidden="true">
      {Array.from({ length: MARKS_TO_OPEN }, (_, i) => (
        <g key={i} transform={`translate(${i * 28} 0)`}>
          {i < n ? (
            <path className={i >= n - fresh ? 'fresh' : ''} d="M5.5 22.5Q13 15 22 5.5M6 6Q14.5 13 21.5 22" />
          ) : (
            <circle cx="14" cy="14" r="1.5" className="empty" />
          )}
        </g>
      ))}
    </svg>
  )
}

function Scoreboard({ game, cards, fresh = {}, onHit, scoring = [] }: {
  game: GameView
  cards: Card[]
  /** Marks added this round by the side that is up. */
  fresh?: RoundEntry['marks']
  onHit?: (row: Row) => void
  /** Rows where the side that is up scores with a tap. */
  scoring?: Row[]
}) {
  // Numbers run down the middle, with a side either side of them.
  const [left, right] = cards as [Card, Card]
  const up = game.turnSideId

  const head = (c: Card) => (
    <SideHead game={game} sideId={c.sideId} total={c.total} note={c.started ? undefined : 'Needs double'} />
  )
  const cell = (c: Card, row: Row) => {
    const n = c.marks[row] ?? 0
    const isUp = c.sideId === up
    const chalk = <Chalk n={n} fresh={isUp ? (fresh[row] ?? 0) : 0} />
    const said = `${n} of ${MARKS_TO_OPEN} marks${n >= MARKS_TO_OPEN ? ', open' : ''}`
    return (
      <td className={`${isUp ? 'up' : ''} ${isOpen(c, row) ? 'open' : ''}`}>
        {isUp && onHit && (n < MARKS_TO_OPEN || scoring.includes(row)) ? (
          <button
            aria-label={n < MARKS_TO_OPEN ? `Mark ${ROW_NAME[row]}, ${said}` : `Score ${hitValue(row)} on ${row}`}
            onClick={() => onHit(row)}
          >
            {chalk}
          </button>
        ) : (
          <>
            {chalk}
            <span className="sr">{said}</span>
          </>
        )}
      </td>
    )
  }

  return (
    <table className="scoreboard">
      <thead>
        <tr>
          {head(left)}
          <td className="mid" />
          {head(right)}
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row) => {
          const done = cards.every((c) => isOpen(c, row))
          return (
            <tr key={row} className={done ? 'done' : ''}>
              {cell(left, row)}
              <th scope="row" className="mid" aria-label={`${ROW_NAME[row]}${done ? ', finished' : ''}`}>
                <span>{ROW_SHORT[row] ?? row}</span>
              </th>
              {cell(right, row)}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Result(props: Props) {
  const { cards, shanghai } = props.game.killer!
  const total = cards.find((c) => c.sideId === props.game.winnerId)?.total
  return (
    <WinnerScreen {...props} how={shanghai ? 'Won with a Shanghai.' : `Finished on ${total} points.`}>
      <Scoreboard game={props.game} cards={cards} />
    </WinnerScreen>
  )
}

export function KillerRules({ level }: { level?: Level }) {
  return (
    <div className="rules">
      <p>
        One player against one, or two teams of 2, 3 or 4. Open everything on the board and finish with the highest score.
      </p>
      <ul>
        <li>The board has 20 down to 10, any double (D), any treble (T) and the bull (B).</li>
        <li>Three marks open a number. They can come in different rounds. A single is one mark, a double two and a treble three.</li>
        <li>You can mark a double or treble on its number, or as one mark on the D or T row.</li>
        <li>Once a number is open, more hits on it score what the dart is worth, until the other side has closed it with three marks too.</li>
        <li>After your three darts, tap every hit and finish the round. On an open number each tap adds its points, so a double 20 is two taps. You can type the score instead, and you type it for D, T and B.</li>
        <li>You win as soon as you have everything open and the other side isn't ahead of you.</li>
        <li>
          Shanghai: hit a single, a double and a treble of the same number in one turn and you win on the spot, whatever the
          score. Tap Shanghai at the top.
        </li>
        <li>The app draws who starts your first game. After that, the side that went second starts the next one, whichever game it is.</li>
        <li>In teams, partners share a column and take turns throwing.</li>
      </ul>
      <p>
        <strong>Easy{level === 'easy' && ' (this game)'}:</strong> every double and treble counts on the D and T rows, even
        below 10. No double needed to start.
      </p>
      <p>
        <strong>Pro{level === 'pro' && ' (this game)'}:</strong> hit a double to get in, and that double counts. Only 10 and
        up count, on the D and T rows too.
      </p>
    </div>
  )
}
