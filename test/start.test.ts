import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, GAMES, joinGame, type Action, type GameName, type GameState } from '../shared/game.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, Math.random)
function lobby(game: GameName, names: string[], teams = false) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! }, game)
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  return teams ? run(g, names[0]!, { type: 'set_mode', mode: 'teams' }) : g
}
const start = (g: GameState) => run(g, g.hostSeatId, { type: 'start' })
const rematch = (g: GameState) => run({ ...g, phase: 'over' }, g.hostSeatId, { type: 'rematch' })
const hostStarts = (g: GameState) => g.sides[0]!.seatIds.includes(g.hostSeatId)

for (const game of GAMES) {
  test(`${game}: two sides take turns to start, and the first game is a draw`, () => {
    for (const names of [['Ana', 'Ben'], ['Ana', 'Ben', 'Cas', 'Dee']]) {
      const first = lobby(game, names, names.length > 2)
      assert.equal(new Set(Array.from({ length: 100 }, () => hostStarts(start(first)))).size, 2)
      let g = start(first)
      for (let i = 0; i < 20; i++) {
        const before = hostStarts(g)
        g = start(rematch(g))
        assert.equal(hostStarts(g), !before)
      }
    }
  })

  test(`${game}: anyone can open for their team`, () => {
    const g = lobby(game, ['Ana', 'Ben', 'Cas', 'Dee'], true)
    const openers = Array.from({ length: 200 }, () => start(g).throwerSeatId)
    assert.deepEqual([...new Set(openers)].sort(), ['Ana', 'Ben', 'Cas', 'Dee'])
  })
}

test('with three or four players the host never starts twice in a row, and still gets a fair share', () => {
  for (const names of [['Ana', 'Ben', 'Cas'], ['Ana', 'Ben', 'Cas', 'Dee']]) {
    let g = start(lobby('battle', names))
    const starts: Record<string, number> = {}
    for (let i = 0; i < 4000; i++) {
      const before = hostStarts(g)
      g = start(rematch(g))
      assert.ok(!(before && hostStarts(g)))
      assert.equal(new Set(g.sides.flatMap((s) => s.seatIds)).size, names.length)
      starts[g.throwerSeatId!] = (starts[g.throwerSeatId!] ?? 0) + 1
    }
    for (const n of names) assert.ok(Math.abs(starts[n]! / 4000 - 1 / names.length) < 0.05, `${n} started ${starts[n]}`)
  }
})
