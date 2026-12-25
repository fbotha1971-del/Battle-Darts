import type { GameName, GameView } from './game.ts'
import type { Access } from './pricing.ts'
import type { Outcome } from './results.ts'

/** What a phone gets each time anything in its game changes. */
export type Snapshot = {
  version: number
  game: GameView
  /** Seats with the game open right now. */
  online: string[]
}

export type Me = {
  user: { id: string; name: string } | null
  games: string[]
  /** Friend requests waiting for an answer. */
  requests: number
  /** Null when signed out. */
  access: Access | null
}

/** A form for the browser to post to Payfast. */
export type Checkout = { url: string; fields: string[][] }

export type Person = { id: string; name: string }

/** One game's line in someone's stats. */
export type GameStats = {
  game: GameName
  played: number
  won: number
  /**
   * 501 and 301: points per turn. Killer and Kricket: points or runs they threw per game.
   * 7's: their side's final score. Battle Darts: numbers their side knocked out per game.
   * Null when they never got a turn.
   */
  average: number | null
  /** Kricket only, per game. */
  wickets: number | null
}

/** The latest game with someone who played without an account. */
export type GuestScore = {
  name: string
  game: GameName
  finishedAt: string
  score: number
  outcome: Outcome
  myScore: number
  /** They were on the same side. */
  partner: boolean
}

export type Stats = {
  /** Averages and friends' stats are left out, because they haven't paid for a game. */
  locked: boolean
  games: GameStats[]
  guests: GuestScore[]
  friends: Person[]
  /** People asking to be friends. */
  requests: Person[]
  /** People asked who haven't answered. */
  sent: Person[]
  /** Members they have played with and could ask. */
  suggestions: Person[]
}

export type FriendStats = { name: string; games: GameStats[] }
