import {
  cardsFor, checkRound, hasWon, isOpen, ROWS, TEAM_SIZES, type Card, type Level, type Round, type RoundEntry, type Row,
} from './killer.ts'
import { checkBat, checkBowl, matchFor, type Bat, type Bowl, type Delivery, type Match } from './kricket.ts'
import {
  checkHits, LAST_NUMBER, nextRound, numberIn, pointsFor, sevensCard, sevensResult,
  type Hit, type Penalty, type SevensCard, type SevensResult, type Throw,
} from './sevens.ts'
import { checkVisit, leftFor, type Visit, type VisitEntry } from './x01.ts'

/**
 * Battle Darts rules, plus the lobby and turn order that the scoreboard games share. Pure functions over a plain JSON state, so the server can
 * store it as one row and the tests can play whole games without a network.
 *
 * GameState holds every secret number. It must never be sent to a client:
 * send viewFor(state, seatId) instead.
 */

export const NUMBERS_PER_SIDE = 3
export const DARTS_PER_TURN = 3

export const GAMES = ['battle', 'killer', '501', '301', 'kricket', 'sevens'] as const
export type GameName = (typeof GAMES)[number]
/** 'kricket' was the first spelling. Saved games and results have it, so the id stays. */
export const GAME_NAME: Record<GameName, string> = { battle: 'Battle Darts', killer: 'Killer', 501: '501', 301: '301', kricket: 'Cricket', sevens: "7's" }

/** Every game but Battle Darts: two sides who type in their own scores. */
export const isScoreboard = (game: GameName) => game !== 'battle'
/** 501 and 301. */
const isX01 = (game: GameName) => game === '501' || game === '301'

export type Mode = 'solo' | 'teams'
export type Phase = 'lobby' | 'throwing' | 'confirming' | 'disputed' | 'over'

/** number 0 is a miss, 25 is the bull. */
export type Dart = { number: number; multiplier: 1 | 2 | 3 }

export type Seat = {
  id: string
  name: string
  team: 0 | 1
  gone: boolean
  /** Typed in by name. A partner, or the host of a scoreboard game, enters their darts. */
  phoneless?: boolean
}

export type Side = {
  id: string
  name: string
  seatIds: string[]
  numbers: number[]
  /** Own numbers that have been closed, by anyone. */
  lost: number[]
  /** Numbers this side closed that nobody was holding. */
  closed: number[]
  /** Opponents' numbers this side knocked out. */
  taken: number[]
  /** Which team member throws next time this side is up. */
  nextMember: number
}

export type PendingHit = { number: number; ownerId: string; confirmed: boolean }

export type PendingTurn = {
  darts: Dart[]
  hits: PendingHit[]
  disputedBy: string | null
  voidProposed: boolean
}

export type EventKind =
  | 'started'
  | 'closed'
  | 'knockout'
  | 'own'
  | 'nothing'
  | 'voided'
  | 'skipped'
  | 'host_confirmed'
  | 'left'
  | 'out'
  | 'won'
  | 'round'
  | 'undone'
  | 'innings'
  | 'tied'
  | 'penalty'
  | 'replay'

export type GameEvent = {
  id: number
  turn: number
  kind: EventKind
  /** Side that acted. */
  sideId: string | null
  /** Side it happened to. */
  targetId: string | null
  number: number | null
  /** Player name, for events about one person. */
  name: string | null
  /** Killer: rows opened in this round. */
  rows?: Row[]
  /** Killer: this round won the game with a Shanghai. */
  shanghai?: boolean
  /** 501 and 301: what the side has left after this round. */
  left?: number
  /** 501 and 301: the round didn't count. */
  bust?: boolean
  /** Cricket: the numbers bowled in this round. */
  wickets?: number[]
  /** 7's: the number thrown at. */
  target?: number
  /** 7's: what the side paid because nobody hit it. */
  penalty?: Penalty
}

export type GameState = {
  code: string
  game: GameName
  /** Killer only, like rounds and draft. */
  level: Level
  rounds: Round[]
  /** A round that was taken back, for the thrower to correct. */
  draft: RoundEntry | null
  /** 501 and 301 only: every turn, and one that was taken back. */
  visits: Visit[]
  visitDraft: VisitEntry | null
  /** Cricket only: every turn, and one that was taken back. */
  deliveries: Delivery[]
  deliveryDraft: Bat | Bowl | null
  /** 7's only: every turn, and one that was taken back. */
  throws: Throw[]
  throwDraft: Hit[] | null
  /** Before the start: whether the host's side threw first in the last game, whichever game that was. */
  hostWentFirst?: boolean
  mode: Mode
  phase: Phase
  hostSeatId: string
  seats: Seat[]
  sides: Side[]
  turnSide: number
  turn: number
  throwerSeatId: string | null
  pending: PendingTurn | null
  events: GameEvent[]
  winnerId: string | null
}

export type Action =
  | { type: 'set_game'; game: GameName }
  | { type: 'set_level'; level: Level }
  | { type: 'add_player'; name: string }
  | { type: 'round'; round: RoundEntry }
  | { type: 'visit'; score: number; bust?: boolean; double?: boolean }
  | { type: 'bat'; runs: number }
  | { type: 'bowl'; hits: Hit[] }
  | { type: 'hits'; hits: Hit[] }
  | { type: 'undo_round' }
  | { type: 'set_mode'; mode: Mode }
  | { type: 'set_team'; seatId: string; team: 0 | 1 }
  | { type: 'start' }
  | { type: 'submit'; darts: Dart[] }
  | { type: 'confirm' }
  | { type: 'dispute' }
  | { type: 'correct' }
  | { type: 'stand_by' }
  | { type: 'propose_void' }
  | { type: 'agree_void' }
  | { type: 'host_skip' }
  | { type: 'remove'; seatId: string }
  | { type: 'claim_host' }
  | { type: 'rematch' }

/** A move the rules don't allow. The message is shown to the player. */
export class RuleError extends Error {}

export type Random = () => number

/** How many can be in the lobby. startProblem checks that they fit the chosen game. */
export const maxPlayers = (game: GameName) => (isScoreboard(game) ? 2 * Math.max(...TEAM_SIZES) : 4)

const EVENT_LIMIT = 200

export function createGame(code: string, host: { id: string; name: string }, game: GameName = 'battle'): GameState {
  if (!GAMES.includes(game)) throw new RuleError('Unknown game.')
  return {
    code,
    game,
    level: 'easy',
    rounds: [],
    draft: null,
    visits: [],
    visitDraft: null,
    deliveries: [],
    deliveryDraft: null,
    throws: [],
    throwDraft: null,
    mode: 'solo',
    phase: 'lobby',
    hostSeatId: host.id,
    seats: [{ id: host.id, name: cleanName(host.name), team: 0, gone: false }],
    sides: [],
    turnSide: 0,
    turn: 0,
    throwerSeatId: null,
    pending: null,
    events: [],
    winnerId: null,
  }
}

/** Fills in what games saved by an older version don't have. */
export function upgrade(saved: GameState): GameState {
  return {
    ...saved,
    game: saved.game ?? 'battle',
    level: saved.level ?? 'easy',
    rounds: saved.rounds ?? [],
    draft: saved.draft ?? null,
    visits: saved.visits ?? [],
    visitDraft: saved.visitDraft ?? null,
    deliveries: saved.deliveries ?? [],
    deliveryDraft: saved.deliveryDraft ?? null,
    throws: saved.throws ?? [],
    throwDraft: saved.throwDraft ?? null,
  }
}

export function cleanName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim()
  if (name.length < 1) throw new RuleError('Enter a name.')
  if (name.length > 16) throw new RuleError('Keep the name to 16 characters or fewer.')
  return name
}

export function joinGame(
  state: GameState,
  seat: { id: string; name: string; phoneless?: boolean; team?: 0 | 1 },
): GameState {
  if (state.phase !== 'lobby') throw new RuleError('This game has already started.')
  if (state.seats.length >= maxPlayers(state.game)) throw new RuleError('This game is full.')
  const name = cleanName(seat.name)
  if (state.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    throw new RuleError(`Someone is already called ${name}. Pick another name.`)
  }
  const next = structuredClone(state)
  const inTeamOne = next.seats.filter((s) => s.team === 0).length
  // Fill the teams evenly, so the first two phones to join lead one team each.
  const team = seat.team ?? (inTeamOne < (next.seats.length + 1) / 2 ? 0 : 1)
  next.seats.push({ id: seat.id, name, team, gone: false, phoneless: seat.phoneless })
  return next
}

/** Numbers closed by one turn: two darts in it, or a double or treble. */
export function closedBy(darts: Dart[]): number[] {
  const hits = new Map<number, number>()
  for (const d of darts) {
    if (d.number >= 1 && d.number <= 20) {
      hits.set(d.number, (hits.get(d.number) ?? 0) + d.multiplier)
    }
  }
  return [...hits].filter(([, n]) => n >= 2).map(([number]) => number)
}

export function validateDarts(darts: unknown): Dart[] {
  if (!Array.isArray(darts) || darts.length !== DARTS_PER_TURN) {
    throw new RuleError('Enter all three darts. Use Miss for any that missed.')
  }
  return darts.map((d) => {
    const number = d?.number
    const multiplier = d?.multiplier
    const onBoard = Number.isInteger(number) && number >= 1 && number <= 20
    const ok =
      (onBoard && [1, 2, 3].includes(multiplier)) ||
      (number === 25 && [1, 2].includes(multiplier)) ||
      (number === 0 && multiplier === 1)
    if (!ok) throw new RuleError('That dart is not on the board.')
    return { number, multiplier }
  })
}

export const left = (side: Side) => side.numbers.length - side.lost.length

/** Numbers opponents of `side` closed on themselves. Everyone is told about those. */
const ownGoals = (state: GameState, side: Side): number[] => {
  const taken = state.sides.flatMap((s) => s.taken)
  return state.sides.filter((s) => s !== side).flatMap((s) => s.lost.filter((n) => !taken.includes(n)))
}

/** In the Battle Darts lobby, a phone can take back the partner it typed in. */
export const typedPartner = (state: Pick<GameState, 'game' | 'phase' | 'mode'>, seat: Seat, target?: Seat) =>
  state.game === 'battle' && state.phase === 'lobby' && state.mode === 'teams' &&
  target?.phoneless === true && target.team === seat.team

/** Someone on this side is still playing. In Battle Darts that takes a phone, to see the numbers. */
const present = (state: GameState, side: Side) =>
  state.seats.some((s) => side.seatIds.includes(s.id) && !s.gone && (isScoreboard(state.game) || !s.phoneless))

const alive = (state: GameState, side: Side) =>
  (isScoreboard(state.game) || left(side) > 0) && present(state, side)

/** Killer: one side's card and the other side's. */
function killerCards(state: GameState, sideId: string): [Card, Card] {
  const ids = state.sides.map((s) => s.id)
  const cards = cardsFor(ids, state.rounds, state.level)
  return [cards.find((c) => c.sideId === sideId)!, cards.find((c) => c.sideId !== sideId)!]
}

/** 501 and 301: what a side still has to score. */
const x01Left = (state: GameState, sideId: string) => leftFor(sideId, state.visits, Number(state.game))

/** Cricket: both innings so far. Sides bat in the order they are listed. */
const kricketMatch = (state: GameState): Match => matchFor(state.sides.map((s) => s.id), state.deliveries)

/** 7's: each side's card, in the same order as the sides. */
const sevensCards = (state: GameState) => state.sides.map((s) => sevensCard(s.id, state.throws))

/** 7's: who in the side that is up still has to throw at its number, the current thrower included. */
function sevensToThrow(state: GameState): Seat[] {
  const side = state.sides[state.turnSide]!
  const round = nextRound(sevensCard(side.id, state.throws))
  const threw = state.throws.filter((t) => t.sideId === side.id && t.round === round).map((t) => t.seatId)
  return state.seats.filter((s) => side.seatIds.includes(s.id) && !s.gone && !threw.includes(s.id))
}

/** 7's: moves on after a throw, to a partner who still has to go or else to the other side. */
function afterThrow(state: GameState) {
  const more = sevensToThrow(state).length > 0
  const side = state.sides[state.turnSide]!
  if (!more) {
    const last = state.throws.at(-1)!
    last.ends = true
    const { goes, total } = sevensCard(side.id, state.throws)
    const { penalty } = goes.at(-1)!
    if (penalty) log(state, 'penalty', { sideId: side.id, target: numberIn(last.round), penalty, number: total })
  }
  if (finishIfWon(state)) return
  const rounds = sevensCards(state).map(nextRound)
  if (!more && rounds.every((round) => round === rounds[0] && round > LAST_NUMBER)) log(state, 'replay')
  endTurn(state, more)
}

/** Scoreboards: you mark your own side's card, and the host marks for sides without a phone. */
function canMark(state: GameState, seatId: string | null, side: Side | null): boolean {
  if (!side || !seatId) return false
  if (side.seatIds.includes(seatId)) return true
  const members = state.seats.filter((s) => side.seatIds.includes(s.id) && !s.gone)
  return seatId === state.hostSeatId && members.every((s) => s.phoneless)
}

/** Scoreboards: the round that can still be taken back, which is only ever the latest turn. */
function undoable(state: GameState, seatId: string | null): Round | Visit | Delivery | Throw | null {
  const played =
    state.game === 'sevens' ? state.throws
    : state.game === 'kricket' ? state.deliveries
    : isX01(state.game) ? state.visits
    : state.rounds
  const last = played.at(-1)
  if (!last || !seatId) return null
  if (last.turn !== (state.phase === 'over' ? state.turn : state.turn - 1)) return null
  const side = state.sides.find((s) => s.id === last.sideId)!
  if (!present(state, side)) return null
  // In 7's everyone throws once at each number, so nobody can take over a throw from someone who left.
  if (state.game === 'sevens' && state.seats.find((s) => s.id === last.seatId)?.gone) return null
  return seatId === state.hostSeatId || canMark(state, seatId, side) ? last : null
}

const sideOf = (state: GameState, seatId: string | null) =>
  state.sides.find((s) => seatId !== null && s.seatIds.includes(seatId)) ?? null

function shuffle<T>(items: T[], random: Random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

function log(state: GameState, kind: EventKind, detail: Partial<GameEvent> = {}) {
  const id = (state.events.at(-1)?.id ?? 0) + 1
  state.events.push({
    id,
    turn: state.turn,
    kind,
    sideId: null,
    targetId: null,
    number: null,
    name: null,
    ...detail,
  })
  if (state.events.length > EVENT_LIMIT) state.events.shift()
}

/**
 * Applies one action by one seat and returns the new state.
 * `random` must be a secure source on the server, because it deals the numbers.
 */
export function act(state: GameState, seatId: string, action: Action, random: Random): GameState {
  const next = structuredClone(state)
  const seat = next.seats.find((s) => s.id === seatId)
  if (!seat || seat.gone) throw new RuleError('You are not in this game.')
  const isHost = next.hostSeatId === seatId
  const mySide = sideOf(next, seatId)
  const current = next.sides[next.turnSide] ?? null

  const need = (ok: boolean, message: string) => {
    if (!ok) throw new RuleError(message)
  }
  const phase = (...phases: Phase[]) =>
    need(phases.includes(next.phase), 'The game has moved on. Have another look at the board.')
  const host = () => need(isHost, 'Only the host can do that.')
  const thrower = () => need(mySide !== null && mySide === current, 'It is not your turn.')

  const playing = (ok: boolean) => need(ok, 'That move belongs to a different game.')

  switch (action.type) {
    case 'set_game':
      phase('lobby')
      host()
      need(GAMES.includes(action.game), 'Unknown game.')
      next.game = action.game
      return next

    case 'set_level':
      phase('lobby')
      host()
      need(action.level === 'easy' || action.level === 'pro', 'Unknown level.')
      next.level = action.level
      return next

    case 'add_player': {
      phase('lobby')
      let team: 0 | 1 | undefined
      if (isScoreboard(next.game)) host()
      else {
        // Partners share one board, so each phone types in its own partner.
        need(next.mode === 'teams', 'Everyone needs a phone unless you play in teams.')
        team = seat.team
        need(next.seats.filter((s) => s.team === team).length < 2, 'Your team already has two players.')
      }
      let n = 1
      while (next.seats.some((s) => s.id === `phoneless-${n}`)) n++
      return joinGame(next, { id: `phoneless-${n}`, name: String(action.name ?? ''), phoneless: true, team })
    }

    case 'round': {
      playing(next.game === 'killer')
      phase('throwing')
      need(canMark(next, seatId, current), 'It is not your turn.')
      const [card, opponent] = killerCards(next, current!.id)
      const entry = checkRound(action.round, card, opponent)
      if (typeof entry === 'string') throw new RuleError(entry)
      next.rounds.push({ ...entry, turn: next.turn, sideId: current!.id, seatId: next.throwerSeatId })
      const [after] = killerCards(next, current!.id)
      const rows = ROWS.filter((row) => isOpen(after, row) && !isOpen(card, row))
      log(next, 'round', { sideId: current!.id, number: entry.score, rows, shanghai: entry.shanghai })
      if (!finishIfWon(next)) endTurn(next)
      return next
    }

    case 'visit': {
      playing(isX01(next.game))
      phase('throwing')
      need(canMark(next, seatId, current), 'It is not your turn.')
      const entry = checkVisit(action, x01Left(next, current!.id))
      if (typeof entry === 'string') throw new RuleError(entry)
      next.visits.push({ ...entry, turn: next.turn, sideId: current!.id, seatId: next.throwerSeatId })
      log(next, 'round', {
        sideId: current!.id, number: entry.score, bust: entry.bust, left: x01Left(next, current!.id),
      })
      if (!finishIfWon(next)) endTurn(next)
      return next
    }

    case 'bat':
    case 'bowl': {
      playing(next.game === 'kricket')
      phase('throwing')
      need(canMark(next, seatId, current), 'It is not your turn.')
      const { innings, current: number } = kricketMatch(next)
      const { sideId: battingId, wickets } = innings[number]
      const batting = battingId === current!.id
      need(batting === (action.type === 'bat'), batting ? 'You are batting this round.' : 'You are bowling this round.')
      const entry = batting ? checkBat(action) : checkBowl(action, wickets)
      if (typeof entry === 'string') throw new RuleError(entry)
      next.deliveries.push({ ...entry, turn: next.turn, sideId: current!.id, seatId: next.throwerSeatId })
      if ('runs' in entry) log(next, 'round', { sideId: current!.id, number: entry.runs })
      else {
        const bowled = Array.from({ length: entry.wickets }, (_, i) => wickets + i + 1)
        log(next, 'round', { sideId: current!.id, wickets: bowled })
      }
      if (finishIfWon(next)) return next
      const swapped = kricketMatch(next).current !== number
      if (swapped) log(next, 'innings', { sideId: current!.id, targetId: battingId, number: innings[number].runs })
      // Whoever bats throws first, so the side that bowled the last wicket goes again.
      endTurn(next, swapped)
      return next
    }

    case 'hits': {
      playing(next.game === 'sevens')
      phase('throwing')
      need(canMark(next, seatId, current), 'It is not your turn.')
      const hits = checkHits(action.hits)
      if (typeof hits === 'string') throw new RuleError(hits)
      const round = nextRound(sevensCard(current!.id, next.throws))
      const number = numberIn(round)
      next.throws.push({ turn: next.turn, sideId: current!.id, seatId: next.throwerSeatId, round, hits, ends: false })
      const name = next.seats.find((s) => s.id === next.throwerSeatId)?.name ?? null
      log(next, 'round', { sideId: current!.id, name, target: number, number: pointsFor(number, hits) })
      afterThrow(next)
      return next
    }

    case 'undo_round': {
      phase('throwing', 'over')
      const last = undoable(next, seatId)
      if (!last) throw new RuleError('That round can no longer be changed.')
      next.events = next.events.filter((e) => e.turn < last.turn || !['round', 'won', 'innings', 'tied', 'penalty', 'replay', 'skipped'].includes(e.kind))
      next.phase = 'throwing'
      next.winnerId = null
      next.turn = last.turn
      next.turnSide = next.sides.findIndex((s) => s.id === last.sideId)
      const side = next.sides[next.turnSide]!
      side.nextMember = Math.max(0, side.seatIds.indexOf(last.seatId ?? ''))
      pickThrower(next)
      if ('marks' in last) {
        next.rounds.pop()
        // A Shanghai tapped by mistake doesn't mean the side got its opening double.
        const started = last.shanghai ? Object.keys(last.marks).length > 0 : last.started
        next.draft = { marks: last.marks, score: last.score, started }
      } else if ('score' in last) {
        next.visits.pop()
        next.visitDraft = { score: last.score, bust: last.bust }
      } else if ('ends' in last) {
        next.throws.pop()
        next.throwDraft = last.hits
      } else {
        next.deliveries.pop()
        next.deliveryDraft = 'runs' in last ? { runs: last.runs } : { wickets: last.wickets, hits: last.hits }
      }
      log(next, 'undone', { sideId: last.sideId })
      return next
    }

    case 'set_mode':
      phase('lobby')
      host()
      need(action.mode === 'solo' || action.mode === 'teams', 'Unknown game type.')
      next.mode = action.mode
      return next

    case 'set_team': {
      phase('lobby')
      need(isHost || action.seatId === seatId, 'Only the host can move other players.')
      need(action.team === 0 || action.team === 1, 'Unknown team.')
      const target = next.seats.find((s) => s.id === action.seatId)
      need(!!target, 'That player has left.')
      target!.team = action.team
      return next
    }

    case 'start':
      phase('lobby')
      host()
      start(next, random)
      return next

    case 'submit': {
      playing(next.game === 'battle')
      phase('throwing')
      thrower()
      const darts = validateDarts(action.darts)
      const hits = closedBy(darts).flatMap((number): PendingHit[] => {
        const owner = next.sides.find(
          (s) => s !== current && alive(next, s) && s.numbers.includes(number) && !s.lost.includes(number),
        )
        return owner ? [{ number, ownerId: owner.id, confirmed: false }] : []
      })
      next.pending = { darts, hits, disputedBy: null, voidProposed: false }
      if (hits.length > 0) next.phase = 'confirming'
      else resolve(next)
      return next
    }

    case 'confirm': {
      phase('confirming')
      const mine = next.pending!.hits.filter((h) => h.ownerId === mySide?.id && !h.confirmed)
      need(mine.length > 0, 'There is nothing for you to confirm.')
      for (const h of mine) h.confirmed = true
      if (next.pending!.hits.every((h) => h.confirmed)) resolve(next)
      return next
    }

    case 'dispute':
      phase('confirming')
      need(
        next.pending!.hits.some((h) => h.ownerId === mySide?.id && !h.confirmed),
        'There is nothing for you to dispute.',
      )
      next.phase = 'disputed'
      next.pending!.disputedBy = mySide!.id
      next.pending!.voidProposed = false
      return next

    case 'correct':
      phase('disputed')
      thrower()
      // Keep the darts so the thrower can edit them instead of starting again.
      next.phase = 'throwing'
      next.pending = { darts: next.pending!.darts, hits: [], disputedBy: null, voidProposed: false }
      return next

    case 'stand_by':
      phase('disputed')
      thrower()
      next.phase = 'confirming'
      next.pending!.disputedBy = null
      next.pending!.voidProposed = false
      return next

    case 'propose_void':
      phase('disputed')
      thrower()
      next.pending!.voidProposed = true
      return next

    case 'agree_void':
      phase('disputed')
      need(
        next.pending!.voidProposed && next.pending!.disputedBy === mySide?.id,
        'There is nothing for you to agree to.',
      )
      log(next, 'voided', { sideId: current!.id })
      endTurn(next)
      return next

    case 'host_skip': {
      phase('throwing', 'confirming', 'disputed')
      host()
      if (next.phase === 'confirming') {
        // The owner has gone quiet, so the host vouches for the darts instead.
        for (const h of next.pending!.hits.filter((h) => !h.confirmed)) {
          h.confirmed = true
          log(next, 'host_confirmed', { targetId: h.ownerId })
        }
        resolve(next)
      } else {
        const name = next.seats.find((s) => s.id === next.throwerSeatId)?.name ?? null
        log(next, 'skipped', { sideId: current!.id, name })
        if (next.game === 'sevens') {
          // Every number has to be thrown at, so a skipped turn is three misses.
          const round = nextRound(sevensCard(current!.id, next.throws))
          next.throws.push({ turn: next.turn, sideId: current!.id, seatId: next.throwerSeatId, round, hits: [], ends: false })
          afterThrow(next)
        } else endTurn(next)
      }
      return next
    }

    case 'remove': {
      const target = next.seats.find((s) => s.id === action.seatId && !s.gone)
      need(isHost || action.seatId === seatId || typedPartner(next, seat, target), 'Only the host can remove other players.')
      need(!!target, 'That player has already left.')
      remove(next, target!)
      return next
    }

    case 'claim_host':
      // The server only lets this through when the host is offline.
      next.hostSeatId = seatId
      return next

    case 'rematch':
      phase('over')
      host()
      next.hostWentFirst = hostSideFirst(next)
      next.phase = 'lobby'
      next.seats = next.seats.filter((s) => !s.gone)
      next.sides = []
      next.turnSide = 0
      next.turn = 0
      next.throwerSeatId = null
      next.pending = null
      next.events = []
      next.rounds = []
      next.draft = null
      next.visits = []
      next.visitDraft = null
      next.deliveries = []
      next.deliveryDraft = null
      next.throws = []
      next.throwDraft = null
      next.winnerId = null
      return next

    default:
      throw new RuleError('Unknown action.')
  }
}

/** Why the game can't start yet, or null when it can. */
export function startProblem({ game, mode, seats }: Pick<GameState, 'game' | 'mode' | 'seats'>): string | null {
  const phoneless = seats.find((s) => s.phoneless)
  if (game === 'battle' && mode === 'solo' && phoneless) {
    return `${phoneless.name} needs a phone to see their secret numbers. Remove them and have them scan the code.`
  }
  if (isScoreboard(game)) {
    if (mode === 'solo') {
      if (seats.length < 2) return 'You need two players.'
      return seats.length > 2 ? 'This is one against one. Pick two teams, or remove a player.' : null
    }
    const one = seats.filter((s) => s.team === 0).length
    const two = seats.length - one
    return one === two && TEAM_SIZES.includes(one) ? null : 'Both teams need the same number of players: 2, 3 or 4.'
  }
  if (seats.length > maxPlayers(game)) return `Battle Darts takes up to ${maxPlayers(game)} players. Remove some first.`
  if (mode === 'solo') {
    return seats.length < 2 ? 'You need at least two players.' : null
  }
  if (seats.length < 4) return `Team games need four players. ${4 - seats.length} to go.`
  if (seats.filter((s) => s.team === 0).length !== 2) return 'Put two players in each team.'
  const without = ([0, 1] as const).find((team) => seats.every((s) => s.team !== team || s.phoneless))
  return without === undefined ? null : `Team ${without + 1} needs a phone to see its secret numbers.`
}

const hostSideFirst = (state: GameState) => state.sides[0]!.seatIds.includes(state.hostSeatId)

/**
 * The order the sides throw in. A draw alone can favour the same side many games in a row, so after the first game
 * two sides take turns to start. With more players the host never starts twice in a row, and still gets a fair share.
 */
function throwingOrder(state: GameState, groups: Seat[][], random: Random): Seat[][] {
  if (state.hostWentFirst === undefined) return shuffle(groups, random)
  const isHosts = (group: Seat[]) => group.some((s) => s.id === state.hostSeatId)
  const hosts = groups.find(isHosts)!
  const [first, ...rest] = shuffle(groups.filter((g) => g !== hosts), random)
  const hostStarts = !state.hostWentFirst && random() * (groups.length - 1) < 1
  return hostStarts ? [hosts, first!, ...rest] : [first!, ...shuffle([hosts, ...rest], random)]
}

function start(state: GameState, random: Random) {
  const problem = startProblem(state)
  if (problem) throw new RuleError(problem)

  const groups =
    state.mode === 'solo'
      ? state.seats.map((s) => [s])
      : [state.seats.filter((s) => s.team === 0), state.seats.filter((s) => s.team === 1)]

  const deck = shuffle(Array.from({ length: 20 }, (_, i) => i + 1), random)
  // The host is the first to sit down, and would otherwise always open for their team.
  const order = throwingOrder(state, groups, random).map((group) => shuffle(group, random))
  delete state.hostWentFirst
  state.sides = order.map((group, i) => ({
    id: `side-${i + 1}`,
    // Up to four names don't fit on a scoreboard.
    name:
      isScoreboard(state.game) && state.mode === 'teams'
        ? `Team ${group[0]!.team + 1}`
        : group.map((s) => s.name).join(' & '),
    seatIds: group.map((s) => s.id),
    numbers:
      state.game === 'battle'
        ? deck.slice(i * NUMBERS_PER_SIDE, (i + 1) * NUMBERS_PER_SIDE).sort((a, b) => a - b)
        : [],
    lost: [],
    closed: [],
    taken: [],
    nextMember: 0,
  }))
  state.phase = 'throwing'
  state.turnSide = 0
  state.turn = 1
  pickThrower(state)
  log(state, 'started', { sideId: state.sides[0]!.id })
}

/** Applies a turn that everyone affected has accepted. */
function resolve(state: GameState) {
  const pending = state.pending!
  const thrower = state.sides[state.turnSide]!
  const numbers = closedBy(pending.darts)
  let changed = false

  // Opponents first: taking the last opponent out wins, even if the same turn
  // would also have cost the thrower their own last number.
  for (const hit of pending.hits) {
    const owner = state.sides.find((s) => s.id === hit.ownerId)!
    if (owner.lost.includes(hit.number)) continue
    owner.lost.push(hit.number)
    thrower.taken.push(hit.number)
    changed = true
    log(state, 'knockout', { sideId: thrower.id, targetId: owner.id, number: hit.number })
    if (left(owner) === 0) log(state, 'out', { targetId: owner.id })
  }
  if (finishIfWon(state)) return

  for (const number of numbers) {
    if (thrower.numbers.includes(number)) {
      if (thrower.lost.includes(number)) continue
      thrower.lost.push(number)
      changed = true
      log(state, 'own', { sideId: thrower.id, targetId: thrower.id, number })
      if (left(thrower) === 0) log(state, 'out', { targetId: thrower.id })
    } else if (![...thrower.taken, ...thrower.closed, ...ownGoals(state, thrower)].includes(number)) {
      thrower.closed.push(number)
      changed = true
      log(state, 'closed', { sideId: thrower.id, number })
    }
  }
  if (!changed) log(state, 'nothing', { sideId: thrower.id })
  if (finishIfWon(state)) return
  endTurn(state)
}

/** Scoreboards: this side has won by its score. */
function hasFinished(state: GameState, side: Side): boolean {
  if (isX01(state.game)) return x01Left(state, side.id) === 0
  if (state.game === 'kricket') {
    const { result } = kricketMatch(state)
    return result !== null && result !== 'tied' && result.winnerId === side.id
  }
  if (state.game === 'sevens') {
    const result = sevensResult(sevensCards(state))
    return result !== null && typeof result === 'object' && result.winnerId === side.id
  }
  if (state.game !== 'killer') return false
  const last = state.rounds.at(-1)
  return last?.shanghai ? last.sideId === side.id : hasWon(...killerCards(state, side.id))
}

function finishIfWon(state: GameState): boolean {
  const standing = state.sides.filter((s) => alive(state, s))
  let winner: Side | null = standing[0] ?? null
  let tied = false
  if (standing.length > 1) {
    const finished = standing.find((s) => hasFinished(state, s))
    const result =
      state.game === 'kricket' ? kricketMatch(state).result
      : state.game === 'sevens' ? sevensResult(sevensCards(state))
      : null
    tied = result === 'tied'
    if (!finished && !tied) return false
    winner = finished ?? null
  }
  state.phase = 'over'
  state.pending = null
  state.throwerSeatId = null
  state.draft = null
  state.visitDraft = null
  state.deliveryDraft = null
  state.throwDraft = null
  state.winnerId = winner?.id ?? null
  log(state, tied ? 'tied' : 'won', { sideId: state.winnerId })
  return true
}

/** `again` gives the same side the next turn too, with its next team member. */
function endTurn(state: GameState, again = false) {
  const side = state.sides[state.turnSide]!
  // Carry on from whoever actually threw, in case a partner has left.
  const threw = side.seatIds.indexOf(state.throwerSeatId ?? '')
  side.nextMember = ((threw < 0 ? side.nextMember : threw) + 1) % side.seatIds.length
  state.pending = null
  state.draft = null
  state.visitDraft = null
  state.deliveryDraft = null
  state.throwDraft = null
  state.phase = 'throwing'
  if (!again) {
    do {
      state.turnSide = (state.turnSide + 1) % state.sides.length
    } while (!alive(state, state.sides[state.turnSide]!))
  }
  state.turn += 1
  pickThrower(state)
}

function pickThrower(state: GameState) {
  const side = state.sides[state.turnSide]!
  for (let i = 0; i < side.seatIds.length; i++) {
    const id = side.seatIds[(side.nextMember + i) % side.seatIds.length]!
    if (!state.seats.find((s) => s.id === id)!.gone) {
      state.throwerSeatId = id
      return
    }
  }
  state.throwerSeatId = null
}

function remove(state: GameState, target: Seat) {
  if (state.phase === 'lobby') {
    if (target.id === state.hostSeatId) {
      throw new RuleError('The host cannot leave the lobby. Close the page to abandon the game.')
    }
    state.seats = state.seats.filter((s) => s.id !== target.id)
    return
  }

  target.gone = true
  if (target.id === state.hostSeatId) {
    const heir = state.seats.find((s) => !s.gone && !s.phoneless)
    if (heir) state.hostSeatId = heir.id
  }
  if (state.phase === 'over') return
  log(state, 'left', { name: target.name, targetId: sideOf(state, target.id)?.id ?? null })

  const side = sideOf(state, target.id)!
  if (present(state, side)) {
    if (state.throwerSeatId !== target.id) return
    // In 7's the others may all have thrown already, and then the side's go is over.
    if (state.game === 'sevens' && sevensToThrow(state).length === 0) afterThrow(state)
    else pickThrower(state)
    return
  }
  // The whole side has left, so it is out of the game.
  if (finishIfWon(state)) return
  if (state.sides[state.turnSide] === side) {
    endTurn(state)
    return
  }
  if (state.pending && state.pending.hits.some((h) => h.ownerId === side.id)) {
    // Nobody is left to confirm these hits, and the side is out anyway.
    state.pending.hits = state.pending.hits.filter((h) => h.ownerId !== side.id)
    if (state.pending.disputedBy === side.id) {
      state.pending.disputedBy = null
      state.phase = 'confirming'
    }
    if (state.phase === 'confirming' && state.pending.hits.every((h) => h.confirmed)) resolve(state)
  }
}

// ---------------------------------------------------------------------------
// What each player is allowed to see

export type Mark = 'own' | 'lost' | 'closed' | 'taken'

export type SideView = {
  id: string
  name: string
  seatIds: string[]
  left: number
  out: boolean
  /** Only once the game is over. */
  reveal: { numbers: number[]; lost: number[] } | null
  /** Battle Darts, for spectators only. */
  board: Record<number, Mark> | null
}

export type PendingView = {
  /** Every dart, for the throwing side only. */
  darts: Dart[] | null
  /** Hits this viewer may see: all for the thrower, their own for an owner. */
  hits: { number: number; ownerId: string; confirmed: boolean; darts: Dart[] }[]
  waitingFor: string[]
  disputedBy: string | null
  voidProposed: boolean
}

export type ScoreboardView = {
  /** Whether this viewer enters the current round. */
  marking: boolean
  /** The side whose last round this viewer may take back. */
  undoSideId: string | null
}

export type X01View = ScoreboardView & {
  /** What each side has left, in the same order as sides. */
  left: number[]
  visits: Visit[]
  draft: VisitEntry | null
}

export type KricketView = ScoreboardView & {
  match: Match
  deliveries: Delivery[]
  draft: Bat | Bowl | null
}

export type SevensView = ScoreboardView & {
  /** In the same order as sides. */
  cards: SevensCard[]
  /** The round being played. After 7 it is the 7 again. */
  round: number
  /** The number the side that is up throws at. */
  number: number
  /** Who in that side throws at it after the current thrower. */
  nextSeatIds: string[]
  draft: Hit[] | null
  result: SevensResult
}

export type KillerView = ScoreboardView & {
  /** In the same order as sides. */
  cards: Card[]
  draft: RoundEntry | null
  /** The game was won with a Shanghai. */
  shanghai: boolean
}

export type GameView = {
  code: string
  game: GameName
  level: Level
  killer: KillerView | null
  x01: X01View | null
  kricket: KricketView | null
  sevens: SevensView | null
  mode: Mode
  phase: Phase
  hostSeatId: string
  seats: Seat[]
  sides: SideView[]
  turn: number
  turnSideId: string | null
  throwerSeatId: string | null
  mySeatId: string | null
  mySideId: string | null
  marks: Record<number, Mark>
  pending: PendingView | null
  events: GameEvent[]
  winnerId: string | null
}

/** One side's board as a spectator sees it: hits, misses and lost numbers, but no number still in play. */
function spectatorBoard(state: GameState, side: Side): Record<number, Mark> {
  const board: Record<number, Mark> = {}
  if (state.phase === 'over') for (const n of side.numbers) board[n] = 'own'
  for (const n of side.closed) board[n] = 'closed'
  for (const n of side.taken) board[n] = 'taken'
  for (const n of side.lost) board[n] = 'lost'
  return board
}

/** What one player may see. With no seat, it is what a spectator may see: everything but the numbers still in play. */
export function viewFor(state: GameState, seatId: string | null): GameView {
  const me = state.seats.find((s) => s.id === seatId) ?? null
  const mine = sideOf(state, me?.id ?? null)
  const over = state.phase === 'over'
  const turnSide = state.phase === 'lobby' || over ? null : (state.sides[state.turnSide] ?? null)

  const marks: Record<number, Mark> = {}
  if (mine) {
    for (const n of mine.closed) marks[n] = 'closed'
    for (const n of [...mine.taken, ...ownGoals(state, mine)]) marks[n] = 'taken'
    for (const n of mine.numbers) marks[n] = mine.lost.includes(n) ? 'lost' : 'own'
  }

  let pending: PendingView | null = null
  if (state.pending) {
    const p = state.pending
    const throwing = mine !== null && mine === turnSide
    pending = {
      darts: throwing ? p.darts : null,
      hits: p.hits
        .filter((h) => throwing || h.ownerId === mine?.id)
        .map((h) => ({ ...h, darts: p.darts.filter((d) => d.number === h.number) })),
      waitingFor: [...new Set(p.hits.filter((h) => !h.confirmed).map((h) => h.ownerId))],
      disputedBy: p.disputedBy,
      voidProposed: p.voidProposed,
    }
  }

  const scoreboard: ScoreboardView = {
    marking: state.phase === 'throwing' && canMark(state, me?.id ?? null, turnSide),
    undoSideId: undoable(state, me && !me.gone ? me.id : null)?.sideId ?? null,
  }
  const x01: X01View | null =
    isX01(state.game) && state.sides.length > 0
      ? {
          ...scoreboard,
          left: state.sides.map((s) => x01Left(state, s.id)),
          visits: state.visits,
          draft: state.visitDraft,
        }
      : null
  const kricket: KricketView | null =
    state.game === 'kricket' && state.sides.length > 0
      ? { ...scoreboard, match: kricketMatch(state), deliveries: state.deliveries, draft: state.deliveryDraft }
      : null
  let sevens: SevensView | null = null
  if (state.game === 'sevens' && state.sides.length > 0) {
    const cards = sevensCards(state)
    const round = over ? Math.max(...cards.map((c) => c.goes.length)) : nextRound(cards[state.turnSide]!)
    sevens = {
      ...scoreboard,
      cards,
      round,
      number: numberIn(round),
      nextSeatIds: over ? [] : sevensToThrow(state).map((s) => s.id).filter((id) => id !== state.throwerSeatId),
      draft: state.throwDraft,
      result: sevensResult(cards),
    }
  }
  const killer: KillerView | null =
    state.game === 'killer' && state.sides.length > 0
      ? {
          ...scoreboard,
          cards: cardsFor(state.sides.map((s) => s.id), state.rounds, state.level),
          draft: state.draft,
          shanghai: over && state.rounds.at(-1)?.shanghai === true,
        }
      : null

  return {
    code: state.code,
    game: state.game,
    level: state.level,
    killer,
    x01,
    kricket,
    sevens,
    mode: state.mode,
    phase: state.phase,
    hostSeatId: state.hostSeatId,
    seats: state.seats,
    sides: state.sides.map((s) => ({
      id: s.id,
      name: s.name,
      seatIds: s.seatIds,
      left: left(s),
      out: !alive(state, s),
      reveal: over ? { numbers: s.numbers, lost: s.lost } : null,
      board: me || isScoreboard(state.game) ? null : spectatorBoard(state, s),
    })),
    turn: state.turn,
    turnSideId: turnSide?.id ?? null,
    throwerSeatId: state.throwerSeatId,
    mySeatId: me?.id ?? null,
    mySideId: mine?.id ?? null,
    marks,
    pending,
    events: state.events.map((e) => {
      const party = mine !== null && (e.sideId === mine.id || e.targetId === mine.id)
      const ownGoal = mine !== null && e.kind === 'own'
      // Numbers in events are always out of play, so a spectator may see them all.
      return over || !me || party || ownGoal || isScoreboard(state.game) ? e : { ...e, number: null }
    }),
    winnerId: state.winnerId,
  }
}
