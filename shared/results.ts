import { left, viewFor, type GameState } from './game.ts'
import { numberIn, pointsFor } from './sevens.ts'

export type Outcome = 'won' | 'lost' | 'tied'

/** How one player did in a finished game. */
export type PlayerResult = {
  seatId: string
  name: string
  side: number
  outcome: Outcome
  /** What the side ended on: points, runs, or what was left in 501, 301 and Battle Darts. */
  score: number
  /** What this player threw. In Battle Darts, the numbers their side knocked out. */
  points: number
  turns: number
  wickets: number
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** Everyone's result in a finished game, or nothing if it ended before anyone threw. */
export function resultsOf(state: GameState): PlayerResult[] {
  if (state.phase !== 'over') return []
  const played = [...state.rounds, ...state.visits, ...state.deliveries, ...state.throws]
  // Battle Darts doesn't store its turns, but only a winning turn ends the game on the first one.
  if (state.turn === 1 && played.length === 0 && state.sides.every((s) => s.taken.length === 0)) return []

  const { killer, x01, kricket, sevens } = viewFor(state, null)
  return state.sides.flatMap((side, i) => {
    const score =
      killer?.cards[i]!.total ??
      x01?.left[i] ??
      kricket?.match.innings[i]!.runs ??
      sevens?.cards[i]!.total ??
      left(side)
    const outcome: Outcome = state.winnerId === null ? 'tied' : state.winnerId === side.id ? 'won' : 'lost'
    return side.seatIds.map((seatId) => {
      const mine = <T extends { seatId: string | null }>(turns: T[]) => turns.filter((t) => t.seatId === seatId)
      const bats = mine(state.deliveries).flatMap((d) => ('runs' in d ? [d.runs] : []))
      const bowls = mine(state.deliveries).flatMap((d) => ('wickets' in d ? [d.wickets] : []))
      const scored =
        state.game === 'killer' ? mine(state.rounds).map((r) => r.score)
        : state.game === 'kricket' ? bats
        : state.game === 'sevens' ? mine(state.throws).map((t) => pointsFor(numberIn(t.round), t.hits))
        : mine(state.visits).map((v) => (v.bust ? 0 : v.score))
      return {
        seatId,
        name: state.seats.find((s) => s.id === seatId)!.name,
        side: i,
        outcome,
        score,
        points: state.game === 'battle' ? side.taken.length : sum(scored),
        turns: scored.length,
        wickets: sum(bowls),
      }
    })
  })
}
