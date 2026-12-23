/**
 * 501 and 301: two sides count down from the same number, and must land on
 * exactly zero with a double. Players type in what each turn scored, so the app
 * asks about the last dart when a turn would reach zero.
 *
 * Only the turns are stored. What a side has left is always worked out from them.
 */

/** The most that three darts can score. */
export const MAX_TURN_SCORE = 180
/** Below the maximum, but no three darts add up to them. */
const IMPOSSIBLE = [163, 166, 169, 172, 173, 175, 176, 178, 179]
/** Up to 170, the scores that three darts can't make with a double at the end. */
const NO_FINISH = [159, 162, 163, 165, 166, 168, 169]
const HIGHEST_FINISH = 170

export type VisitEntry = {
  /** What was typed in. It comes off only when the turn isn't a bust. */
  score: number
  bust: boolean
}
/** One side's turn at the board. */
export type Visit = VisitEntry & { turn: number; sideId: string; seatId: string | null }

/** Whether three darts can add up to this. */
export const canScore = (score: number) => !IMPOSSIBLE.includes(score)

export const canFinish = (score: number) => score >= 2 && score <= HIGHEST_FINISH && !NO_FINISH.includes(score)

/** 1 can't be finished, because the smallest double is 2. */
export const goesBust = (left: number, score: number) =>
  left - score < 0 || left - score === 1 || (left === score && !canFinish(score))

export const leftFor = (sideId: string, visits: Visit[], start: number) =>
  visits.reduce((left, v) => (v.sideId === sideId && !v.bust ? left - v.score : left), start)

/**
 * Checks one turn as typed in by a player. Returns it cleaned up, or what is wrong with it.
 * `double` says whether the last dart was a double, and only matters at zero.
 */
export function checkVisit(raw: any, left: number): VisitEntry | string {
  const score = raw?.score
  if (!Number.isInteger(score) || score < 0 || score > MAX_TURN_SCORE) {
    return `Three darts score from 0 to ${MAX_TURN_SCORE}.`
  }
  if (raw.bust === true) return { score, bust: true }
  if (!canScore(score)) return `Three darts can't score ${score}. Add it up again.`
  if (goesBust(left, score)) return { score, bust: true }
  if (score < left) return { score, bust: false }
  if (typeof raw.double !== 'boolean') return 'Was the last dart a double?'
  return { score, bust: !raw.double }
}
