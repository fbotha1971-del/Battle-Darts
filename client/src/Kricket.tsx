import { useState } from 'react'
import type { GameView } from '../../shared/game.ts'
import { checkBat, MAX_HITS, wicketsAfter, WICKETS } from '../../shared/kricket.ts'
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
      <Wickets down={innings.wickets} />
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
      <Wickets down={match.innings[match.current].wickets} />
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
  const [hits, setHits] = useState<number[]>(draft && 'hits' in draft ? draft.hits : [])
  useUnsaved(hits.length > 0)

  const down = wicketsAfter(before, hits)
  const allOut = down === WICKETS
  const next = down + 1
  const full = hits.length === MAX_HITS || allOut

  return (
    <>
      <div className="status">
        <h1>{heading(game, false)}</h1>
        <p>{allOut ? 'All out!' : `Hit 1 to 10 in order. Next is ${next}.`}</p>
      </div>
      <Wickets down={down} fresh={down - before} />
      <Scores game={game} />
      <div className="round">
        <div className="hits" role="group" aria-label={allOut ? 'All out' : `Hits on ${next}`}>
          {['Single', 'Double', 'Treble'].map((ring, i) => {
            const takes = Math.min(i + 1, WICKETS - down)
            return (
              <button key={ring} disabled={full} onClick={() => setHits([...hits, i + 1])}>
                {allOut ? ring : `${ring} ${next}`}
                <small>{plural(takes || i + 1, 'wicket')}</small>
              </button>
            )
          })}
        </div>
        <button disabled={hits.length === 0} onClick={() => setHits(hits.slice(0, -1))}>
          Undo
        </button>
        <button className="primary" disabled={busy} onClick={() => send({ type: 'bowl', hits })}>
          {hits.length === 0 ? 'No wicket, next' : 'Finish round'}
        </button>
      </div>
      <TakeBack {...props} />
    </>
  )
}

/** The ten numbers the bowler has to hit, with the ones that are down struck off. */
function Wickets({ down, fresh = 0 }: { down: number; fresh?: number }) {
  return (
    <ol className="wickets" aria-label={`${plural(down, 'wicket')} down`}>
      {Array.from({ length: WICKETS }, (_, i) => (
        <li key={i} className={i === down ? 'next' : i < down ? (i >= down - fresh ? 'down fresh' : 'down') : ''}>
          {i + 1}
          {i < down && <span className="sr"> down</span>}
        </li>
      ))}
    </ol>
  )
}

/** Each side's runs round by round, with the latest at the top. */
function Scores({ game }: { game: GameView }) {
  const { match, deliveries } = game.kricket!
  const columns = match.innings.map(({ sideId }) => {
    let total = 0
    return deliveries.flatMap((d) => (d.sideId === sideId && 'runs' in d ? [{ runs: d.runs, total: (total += d.runs) }] : []))
  })
  const rounds = Math.max(...columns.map((c) => c.length))

  const head = (i: 0 | 1) => {
    const { sideId, runs, wickets } = match.innings[i]
    const batting = i === match.current && game.phase !== 'over'
    const note =
      wickets === WICKETS ? 'All out' : batting ? `Batting, ${wickets} out` : i > match.current ? 'Bowling' : `${wickets} out`
    return <SideHead game={game} sideId={sideId} total={runs} note={note} />
  }
  const cell = (i: 0 | 1, round: number) => {
    const turn = columns[i]![round]
    return (
      <td className={match.innings[i].sideId === game.turnSideId ? 'up' : ''}>
        {turn && (
          <span className="batted">
            <span className="scored">
              <span aria-hidden="true">+</span>
              {turn.runs}
            </span>
            <span className="sr"> makes </span>
            <span className="rest">{turn.total}</span>
          </span>
        )}
      </td>
    )
  }

  return (
    <table className="scoreboard countdown">
      <thead>
        <tr>
          {head(0)}
          <td className="mid" />
          {head(1)}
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
        <li>Bowling: hit 1 to 10 in order. Each number is a wicket, and you can only hit the next one.</li>
        <li>A double takes two wickets, the number you hit and the one after it. A treble takes three.</li>
        <li>All ten down ends the innings, and the runs stop. Then the sides swap.</li>
        <li>The second side to bat wins as soon as it passes the first side's runs. All out on the same runs is a tie.</li>
        <li>In teams, partners share a score and take turns throwing.</li>
      </ul>
    </div>
  )
}
