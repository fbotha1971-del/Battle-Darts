import { type Hit } from './sevens.ts'
import { canScore, MAX_TURN_SCORE } from './x01.ts'

/**
 * Kricket: one side bats and the other bowls, turn about. The batsman types in
 * what each turn scored, as runs. The bowler has to hit 1 to 10 in order, and
 * every number hit is a wicket. All ten down ends the innings and the sides
 * swap. Most runs wins.
 *
 * Only the turns are stored. Runs, wickets and who is batting are always worked
 * out from them.
 */

export const WICKETS = 10
/** Three trebles. */
export const MAX_ROUND_WICKETS = 9
const MAX_HITS = 3

export type Bat = { runs: number }
/** How many numbers went down. A single takes one, a double two and a treble three. */
export type Bowl = {
  wickets: number
  /** The darts that hit, in order. Turns saved by an older version don't have it. */
  hits?: Hit[]
}
export type Delivery = (Bat | Bowl) & { turn: number; sideId: string; seatId: string | null }

/** One side's batting. */
export type Innings = { sideId: string; runs: number; wickets: number }

export type Match = {
  /** In the same order as the sides, which is the order they bat in. */
  innings: [Innings, Innings]
  /** Which innings is being played. Stays 1 once the match is over. */
  current: 0 | 1
  /** 'tied' when both sides are all out on the same runs. */
  result: { winnerId: string } | 'tied' | null
}

export function matchFor(sideIds: string[], deliveries: Delivery[]): Match {
  const innings = sideIds.map((sideId) => ({ sideId, runs: 0, wickets: 0 })) as [Innings, Innings]
  for (const d of deliveries) {
    const batting = innings.find((i) => ('runs' in d ? i.sideId === d.sideId : i.sideId !== d.sideId))!
    if ('runs' in d) batting.runs += d.runs
    else batting.wickets += d.wickets
  }
  const [first, second] = innings
  const current = first.wickets < WICKETS ? 0 : 1
  let result: Match['result'] = null
  if (current === 1) {
    // Passing the target settles it, as in cricket. The rest of the innings can't change who wins.
    if (second.runs > first.runs) result = { winnerId: second.sideId }
    else if (second.wickets === WICKETS) result = second.runs === first.runs ? 'tied' : { winnerId: first.sideId }
  }
  return { innings, current, result }
}

/** Checks a batting turn as typed in. Returns it cleaned up, or what is wrong with it. */
export function checkBat(raw: any): Bat | string {
  const runs = raw?.runs
  if (!Number.isInteger(runs) || runs < 0 || runs > MAX_TURN_SCORE) return `Three darts score from 0 to ${MAX_TURN_SCORE}.`
  if (!canScore(runs)) return `Three darts can't score ${runs}. Add it up again.`
  return { runs }
}

/** Wickets down after these hits. A treble on 9 takes only the two that are left. */
export const wicketsAfter = (down: number, hits: Hit[]) => hits.reduce<number>((n, hit) => Math.min(WICKETS, n + hit), down)

/** Checks a bowling turn. Returns it cleaned up, or what is wrong with it. */
export function checkBowl(raw: any, down: number): Bowl | string {
  // A phone still on the previous version sends only how many wickets fell.
  if (raw?.hits === undefined) {
    const wickets = raw?.wickets
    if (!Number.isInteger(wickets) || wickets < 0 || wickets > MAX_ROUND_WICKETS) {
      return `Three darts take from 0 to ${MAX_ROUND_WICKETS} wickets.`
    }
    return wickets > WICKETS - down ? `Only ${WICKETS - down} left to take.` : { wickets }
  }
  const hits = raw.hits
  if (!Array.isArray(hits) || !hits.every((h) => h === 1 || h === 2 || h === 3)) return 'Those hits are not on the board.'
  if (hits.length > MAX_HITS) return 'You only have three darts.'
  if (hits.length > 0 && wicketsAfter(down, hits.slice(0, -1)) === WICKETS) return 'They are already all out.'
  return { wickets: wicketsAfter(down, hits) - down, hits: [...hits] }
}
