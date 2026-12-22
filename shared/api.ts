import type { GameView } from './game.ts'

/** What a phone gets each time anything in its game changes. */
export type Snapshot = {
  version: number
  game: GameView
  /** Seats with the game open right now. */
  online: string[]
}

export type Me = { user: { id: string; name: string } | null; games: string[] }
