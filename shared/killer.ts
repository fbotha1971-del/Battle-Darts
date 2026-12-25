/**
 * Killer: a chalk scoreboard for two sides, either one player against one or two
 * teams of the same size. Each side marks its own column and types in what
 * it scored, as on a pub board, so the app checks entries but doesn't work out
 * the score from the darts.
 *
 * Only the rounds are stored. Marks and totals are always worked out from them,
 * which is what makes taking a round back safe.
 */

export const ROWS = [
  '20', '19', '18', '17', '16', '15', '14', '13', '12', '11', '10', 'doubles', 'trebles', 'bull',
] as const
export type Row = (typeof ROWS)[number]
export type Level = 'easy' | 'pro'
export type Marks = Partial<Record<Row, number>>

export const TEAM_SIZES = [2, 3, 4]
export const MARKS_TO_OPEN = 3
/** Three trebles. */
export const MAX_ROUND_MARKS = 9
/** Three treble twenties. */
export const MAX_ROUND_SCORE = 180

export type RoundEntry = {
  marks: Marks
  score: number
  /** Pro: the side is in the game, because it has hit its opening double. */
  started: boolean
  /** A single, double and treble of one number in the same turn. Wins outright. */
  shanghai?: boolean
}
export type Round = RoundEntry & { turn: number; sideId: string; seatId: string | null }

export type Card = { sideId: string; started: boolean; marks: Marks; total: number }

export const isOpen = (card: Card, row: Row) => (card.marks[row] ?? 0) >= MARKS_TO_OPEN

/** Rows this side has open that the other side still has to close. */
export const scoringRows = (card: Card, opponent: Card) =>
  ROWS.filter((row) => isOpen(card, row) && !isOpen(opponent, row))

/** What one more hit on an open number scores. Doubles, trebles and the bull vary, so those are typed. */
export const hitValue = (row: Row): number | null => Number(row) || null

export function addRound(card: Card, round: RoundEntry): Card {
  const marks = { ...card.marks }
  for (const row of ROWS) if (round.marks[row]) marks[row] = (marks[row] ?? 0) + round.marks[row]
  return { ...card, started: card.started || round.started, marks, total: card.total + round.score }
}

export function cardsFor(sideIds: string[], rounds: Round[], level: Level): Card[] {
  return sideIds.map((sideId) =>
    rounds
      .filter((r) => r.sideId === sideId)
      .reduce<Card>(addRound, { sideId, started: level === 'easy', marks: {}, total: 0 }),
  )
}

/** Checks one round as typed in by a player. Returns it cleaned up, or what is wrong with it. */
export function checkRound(raw: any, card: Card, opponent: Card): RoundEntry | string {
  const score = raw?.score
  if (!Number.isInteger(score) || score < 0 || score > MAX_ROUND_SCORE) {
    return `A round scores from 0 to ${MAX_ROUND_SCORE}.`
  }
  const marks: Marks = {}
  let count = 0
  for (const [row, n] of Object.entries(raw.marks ?? {})) {
    if (!ROWS.includes(row as Row) || !Number.isInteger(n) || (n as number) < 1) return 'Those marks are not on the board.'
    if ((card.marks[row as Row] ?? 0) + (n as number) > MARKS_TO_OPEN) return 'Three marks open a number. Leave the rest off.'
    marks[row as Row] = n as number
    count += n as number
  }
  if (count > MAX_ROUND_MARKS) return `Three darts can't make more than ${MAX_ROUND_MARKS} marks.`

  // A Shanghai has a double in it, so it also gets a side into a Pro game.
  const shanghai = raw.shanghai === true
  const started = card.started || raw.started === true || shanghai
  if (!started && (count > 0 || score > 0)) return 'You need a double to get into the game first.'
  const entry: RoundEntry = { marks, score, started, ...(shanghai && { shanghai }) }
  if (score > 0 && scoringRows(addRound(card, entry), opponent).length === 0) {
    return 'You can only score on a number you have open and the other side does not.'
  }
  return entry
}

/** A side with everything open wins unless the other side is ahead. */
export const hasWon = (card: Card, opponent: Card) =>
  ROWS.every((row) => isOpen(card, row)) && opponent.total <= card.total
