import { useState } from 'react'
import type { GameView } from '../../shared/game.ts'
import { checkBat, mostWickets, WICKETS } from '../../shared/kricket.ts'
import { SideHead, TakeBack, WinnerScreen, type ScoreboardProps as Props } from './Scoreboard.tsx'
import { useUnsaved } from './update.ts'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function KricketPlay(props: Props) {
  const { game } = props
  if (game.phase === 'over') return <Result {...props} />
  const { match, marking } = game.kricket!
  const innings = match.innings[match.current]
  const batting = innings.sideId === game.turnSideId
  if (marking) {
    return batting ? <Batting key={game.turn} {...props} /> : <Bowling key={game.turn} {...props} />
  }
  return (
    <>
      <div className="status">
        <h1>{heading(game, batting)}</h1>
        <p>{batting ? battingHint(game) : `Next number: ${innings.wickets + 1}.`}</p>
      </div>
      <Scores game={game} />
      <TakeBack {...props} />
    </>
  )
}

function heading(game: GameView, batting: boolean) {
  const does = batting ? 'bat' : 'bowl'
  if (game.throwerSeatId === game.mySeatId) return `You ${does}`
  return `${game.seats.find((s) => s.id === game.throwerSeatId)?.name} to ${does}`
}

function battingHint(game: GameView) {
  const { innings, current } = game.kricket!.match
  const [first, second] = innings
  return current === 0 ? 'Score as many runs as you can.' : `${plural(first.runs + 1 - second.runs, 'run')} needed to win.`
}

function Batting(props: Props) {
  const { game, busy, send } = props
  const { match, draft } = game.kricket!
  const [typed, setTyped] = useState(draft && 'runs' in draft ? String(draft.runs) : '')
  useUnsaved(typed !== '')

  const runs = Number(typed)
  const checked = typed === '' ? null : checkBat({ runs })
  const problem = typeof checked === 'string' ? checked : null
  const total = match.innings[match.current].runs + runs
  const wins = match.current === 1 && total > match.innings[0].runs

  return (
    <>
      <div className="status">
        <h1>{heading(game, true)}</h1>
        <p>{battingHint(game)}</p>
      </div>
      <Scores game={game} />
      <form
        className="round"
        onSubmit={(e) => {
          e.preventDefault()
          if (checked && !problem && !busy) void send({ type: 'bat', runs })
        }}
      >
        <label className="round-score">
          Runs this round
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
        <button className="primary" disabled={busy || !checked || !!problem}>
          Finish round
        </button>
        <p id="round-hint" className={problem ? '' : 'quiet'}>
          {problem ?? (checked === null ? 'Add up all three darts.' : wins ? `Makes ${total}, and wins the game.` : `Makes ${total}.`)}
        </p>
      </form>
      <TakeBack {...props} />
    </>
  )
}

function Bowling(props: Props) {
  const { game, busy, send } = props
  const { match, draft } = game.kricket!
  const before = match.innings[match.current].wickets
  const [taken, setTaken] = useState(draft && 'wickets' in draft ? draft.wickets : 0)
  useUnsaved(taken > 0)

  const down = before + taken
  const full = taken === mostWickets(before)

  return (
    <>
      <div className="status">
        <h1>{heading(game, false)}</h1>
        <p>{down === WICKETS ? 'All out!' : full ? 'That is the most three darts can take.' : `Tap ${down + 1} when you hit it.`}</p>
      </div>
      <Scores game={game} taken={taken} onStrike={full ? undefined : () => setTaken(taken + 1)} />
      <div className="round">
        <button disabled={taken === 0} onClick={() => setTaken(taken - 1)}>
          Undo
        </button>
        <button className="primary" disabled={busy} onClick={() => send({ type: 'bowl', wickets: taken })}>
          {taken === 0 ? 'No wicket, next' : 'Finish round'}
        </button>
        <p className="quiet">A double strikes out two numbers, a treble three.</p>
      </div>
      <TakeBack {...props} />
    </>
  )
}

/** Each side's runs, and under them the other side's ten wickets, which it strikes out by bowling. */
function Scores({ game, taken = 0, onStrike }: {
  game: GameView
  /** Struck out this round and not sent yet. */
  taken?: number
  onStrike?: () => void
}) {
  const { innings, current } = game.kricket!.match
  const over = game.phase === 'over'

  const head = (i: 0 | 1) => {
    const batting = i === current
    const note = over ? undefined : batting ? 'Batting' : 'Bowling'
    return <SideHead game={game} sideId={innings[i].sideId} total={innings[i].runs} note={note} />
  }
  const wickets = (i: 0 | 1) => {
    const target = innings[1 - i]!
    const bowling = !over && i !== current
    const fresh = bowling ? taken : 0
    const down = target.wickets + fresh
    const whose = game.sides.find((s) => s.id === target.sideId)!.name
    return (
      <td>
        <small className="whose">{whose}'s wickets</small>
        <ol className="wickets">
          {Array.from({ length: WICKETS }, (_, n) => {
            const struck = n < down
            const state = struck ? (n >= down - fresh ? 'down fresh' : 'down') : bowling ? '' : 'waiting'
            return (
              <li key={n}>
                {bowling && onStrike && n === down ? (
                  <button className="next" aria-label={`Strike out ${n + 1}`} onClick={onStrike}>
                    {n + 1}
                  </button>
                ) : (
                  <span className={state}>
                    <b>{n + 1}</b>
                    {struck && <span className="sr"> out</span>}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </td>
    )
  }

  return (
    <table className="scoreboard kricket">
      <thead>
        <tr>
          {head(0)}
          {head(1)}
        </tr>
      </thead>
      <tbody>
        <tr>
          {wickets(0)}
          {wickets(1)}
        </tr>
      </tbody>
    </table>
  )
}

function Result(props: Props) {
  const { innings, result } = props.game.kricket!.match
  const [first, second] = innings
  const how =
    result === null
      ? 'The other side left the game.'
      : result === 'tied'
        ? `Both sides made ${plural(first.runs, 'run')}.`
        : result.winnerId === first.sideId
          ? `Won by ${plural(first.runs - second.runs, 'run')}.`
          : `Passed ${first.runs} with ${plural(WICKETS - second.wickets, 'wicket')} left.`
  return (
    <WinnerScreen {...props} how={how}>
      <Scores game={props.game} />
    </WinnerScreen>
  )
}

export function KricketRules() {
  return (
    <div className="rules">
      <p>One player against one, or two teams of 2, 3 or 4. One side bats, the other bowls, then you swap. Most runs wins.</p>
      <ul>
        <li>The app draws who bats first. The batsman throws first, then the two sides take turns, three darts each.</li>
        <li>Batting: everything your three darts score counts as runs. Add them up and type them in.</li>
        <li>Bowling: hit 1 to 10 in order, and tap each number to strike it out. Each one is a wicket.</li>
        <li>A double takes two wickets, the number you hit and the one after it, so tap both. A treble takes three.</li>
        <li>All ten down ends the innings, and the runs stop. Then the sides swap.</li>
        <li>The second side to bat wins as soon as it passes the first side's runs. All out on the same runs is a tie.</li>
        <li>In teams, partners share a score and take turns throwing.</li>
      </ul>
    </div>
  )
}
