import { GAMES, type GameName } from './game.ts'

export const FREE_GAMES = 3
/** In cents. */
const FIRST_GAME = 2000
const EXTRA_GAME = 1000
const ALL_GAMES = 5000

/** What can be bought: one game, or all of them. */
export type Item = GameName | 'all'

/** What a member may start and see. */
export type Access = {
  /** Every game and all stats: they paid for all, were here before charging began, or nobody is charged. */
  unlimited: boolean
  freeLeft: number
  /** Games they paid for one by one. */
  games: GameName[]
}

export const UNLIMITED: Access = { unlimited: true, freeLeft: 0, games: [] }

export const isUnlocked = (access: Access, game: GameName) => access.unlimited || access.games.includes(game)
export const canStart = (access: Access, game: GameName) => isUnlocked(access, game) || access.freeLeft > 0
/** Averages and friends' stats are for members who have paid for something. */
export const seesAllStats = (access: Access) => access.unlimited || access.games.length > 0

/** The price in cents, or null when there is nothing to buy. */
export function priceOf(access: Access, item: Item): number | null {
  const next = access.games.length === 0 ? FIRST_GAME : EXTRA_GAME
  if (item !== 'all') return isUnlocked(access, item) ? null : next
  if (access.unlimited) return null
  // Once someone has bought a game, the rest one by one costs no more than everything at once.
  const oneByOne = next + (GAMES.length - access.games.length - 1) * EXTRA_GAME
  return ALL_GAMES < oneByOne ? ALL_GAMES : null
}

export const rand = (cents: number) => `R${cents / 100}`
