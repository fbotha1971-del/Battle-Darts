/**
 * 7's: both sides go for 1, then 2, and so on up to 7. Everyone in a side throws
 * three darts at the number before the other side goes, and only darts in that
 * number score, double on the 6. If nobody in a side hits a 3 its total halves,
 * without a 5 it loses all its points, and without a 7 it can't win. When both
 * sides miss the 7 they go for it again, until at least one has hit it.
 *
 * Only the darts that hit are stored. Totals are always worked out from them.
 */

export const LAST_NUMBER = 7
const DOUBLED = 6
const MAX_HITS = 3

/** 1 for a single, 2 for a double, 3 for a treble. */
export type Hit = 1 | 2 | 3
/** One player's three darts at a number. */
export type Throw = {
  turn: number
  sideId: string
  seatId: string | null
  /** 1 to 7 are the numbers themselves, and every round after that is the 7 again. */
  round: number
  hits: Hit[]
  /** The last throw of the side's go at this number, so what it missed counts. */
  ends: boolean
}

/** What a side pays for missing 3, 5 or 7. Missing the 7 is only final if the other side hits it. */
export type Penalty = 'halved' | 'wiped' | 'lost'
export const PENALTIES: Partial<Record<number, Penalty>> = { 3: 'halved', 5: 'wiped', 7: 'lost' }

/** A side's go in one round. */
export type Go = {
  scored: number
  /** Someone hit it. */
  hit: boolean
  /** The side has thrown all its darts at it. */
  done: boolean
  penalty: Penalty | null
  /** The side's total after it. */
  total: number
}
/** `goes` has one for every round the side has thrown in. */
export type SevensCard = { sideId: string; goes: Go[]; total: number }

/** 'tied' when both sides hit the 7 and have the same total. */
export type SevensResult = { winnerId: string } | 'tied' | null

/** The number that a round goes for. */
export const numberIn = (round: number) => Math.min(round, LAST_NUMBER)

export const pointsFor = (number: number, hits: Hit[]) =>
  hits.reduce((sum, hit) => sum + hit * number, 0) * (number === DOUBLED ? 2 : 1)

export function sevensCard(sideId: string, throws: Throw[]): SevensCard {
  const goes: Go[] = []
  let total = 0
  for (const t of throws) {
    if (t.sideId !== sideId) continue
    const go = (goes[t.round - 1] ??= { scored: 0, hit: false, done: false, penalty: null, total })
    const points = pointsFor(numberIn(t.round), t.hits)
    go.scored += points
    go.hit ||= t.hits.length > 0
    go.done = t.ends
    total += points
    if (t.ends && !go.hit) {
      go.penalty = PENALTIES[numberIn(t.round)] ?? null
      // Half a point goes the player's way.
      if (go.penalty === 'halved') total = Math.ceil(total / 2)
      if (go.penalty === 'wiped') total = 0
    }
    go.total = total
  }
  return { sideId, goes, total }
}

/** The round a side throws in next. */
export const nextRound = (card: SevensCard) => card.goes.filter((go) => go.done).length + 1

export function sevensResult(cards: SevensCard[]): SevensResult {
  const round = Math.min(...cards.map(nextRound)) - 1
  // Both sides get the same number of goes at the 7.
  if (round < LAST_NUMBER || cards.some((card) => card.goes.length > round)) return null
  const [best, second] = cards.filter((card) => card.goes[round - 1]!.hit).sort((a, b) => b.total - a.total)
  if (!best) return null
  return second?.total === best.total ? 'tied' : { winnerId: best.sideId }
}

/** Checks the darts that hit, as entered. Returns them, or what is wrong with them. */
export function checkHits(raw: unknown): Hit[] | string {
  if (!Array.isArray(raw) || raw.length > MAX_HITS || !raw.every((hit) => [1, 2, 3].includes(hit))) {
    return 'Enter up to three darts, each a single, double or treble.'
  }
  return [...raw]
}
