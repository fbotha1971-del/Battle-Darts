import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import { ROWS, type Marks } from '../shared/killer.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, () => 0.999) // Keeps seating order.
/** In teams, players alternate: first and third are partners. */
function killer(names: string[], level: 'easy' | 'pro' = 'easy', teams = false) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! }, 'killer')
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  g = run(g, names[0]!, { type: 'set_level', level })
  if (teams) g = run(g, names[0]!, { type: 'set_mode', mode: 'teams' })
  return run(g, names[0]!, { type: 'start' })
}
const round = (g: GameState, marks: Marks, score = 0, started = false, who = g.throwerSeatId!) =>
  run(g, who, { type: 'round', round: { marks, score, started } })
const card = (g: GameState, i: number) => viewFor(g, null).killer!.cards[i]!
const all = (rows: readonly (typeof ROWS)[number][]) => Object.fromEntries(rows.map((r) => [r, 3])) as Marks
/** Opens every row but the bull over five turns, with the other side missing. */
function nearlyDone(g: GameState) {
  for (let i = 0; i < 13; i += 3) g = round(round(g, all(ROWS.slice(i, Math.min(i + 3, 13)))), {})
  return g
}

test('three marks open a number, and it scores until the other side closes it, over any number of rounds', () => {
  let g = killer(['Ana', 'Ben'])
  assert.throws(() => round(g, { 20: 2 }, 20), /only score/)
  g = round(g, { 20: 3 }, 40)
  assert.equal(card(g, 0).total, 40)
  g = round(g, { 20: 3 })
  assert.throws(() => round(g, {}, 20), /only score/)
  assert.throws(() => round(g, { 20: 1 }), /Three marks/)
  for (let i = 0; i < 3; i++) g = round(round(g, { bull: 1 }), {})
  assert.equal(card(g, 0).marks.bull, 3)
})

test('impossible rounds are refused', () => {
  const g = killer(['Ana', 'Ben'])
  for (const [marks, score] of [
    [{ 20: 3 }, 181], [{ 20: 3 }, -1], [{ 20: 3 }, 1.5], [{ 9: 1 }, 0], [{ 20: -1 }, 0],
    [{ 20: 3, 19: 3, 18: 3, 17: 1 }, 0], [{ 20: 'x' }, 0], [{ toString: 1 }, 0],
  ] as [Marks, number][]) assert.throws(() => round(g, marks, score), RuleError, JSON.stringify([marks, score]))
  assert.throws(() => run(g, 'Ana', { type: 'round' } as unknown as Action), RuleError)
  assert.throws(() => round(g, {}, 0, false, 'Ben'), /not your turn/)
})

test('Pro needs a double to get in, Easy does not', () => {
  let g = killer(['Ana', 'Ben'], 'pro')
  assert.throws(() => round(g, { 20: 1 }), /need a double/)
  g = round(round(g, {}), { 20: 2 }, 0, true)
  assert.deepEqual([card(g, 0).started, card(g, 1).started], [false, true])
  g = round(round(g, {}), { 20: 1 })
  assert.equal(card(g, 1).marks[20], 3)
  assert.equal(card(killer(['Ana', 'Ben']), 0).started, true)
})

test('everything open wins only when nobody is ahead', () => {
  let g = nearlyDone(killer(['Ana', 'Ben']))
  assert.equal(round(g, { bull: 3 }).winnerId, 'side-1')

  g = killer(['Ana', 'Ben'])
  g = round(round(g, {}), { 20: 3 }, 60)
  g = nearlyDone(g)
  g = round(g, { bull: 3 })
  assert.equal(g.phase, 'throwing')
  g = round(round(g, {}), {}, 57) // Ben is on 60, so 57 isn't enough.
  assert.equal(g.phase, 'throwing')
  g = round(round(g, {}), {}, 3)
  assert.equal(g.phase, 'over')
})

test('the last round can be taken back and corrected, even the winning one', () => {
  let g = round(killer(['Ana', 'Ben']), { 20: 3 }, 40)
  assert.throws(() => run(g, 'Ben', { type: 'undo_round' }), /no longer/)
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.equal(g.throwerSeatId, 'Ana')
  assert.deepEqual([card(g, 0).total, g.draft!.score, g.turn], [0, 40, 1])
  g = round(round(g, { 20: 3 }, 20), {})
  assert.equal(viewFor(g, 'Ben').killer!.undoSideId, 'side-2')
  g = run(g, 'Ana', { type: 'host_skip' })
  assert.throws(() => run(g, 'Ana', { type: 'undo_round' }), /no longer/)

  g = round(nearlyDone(killer(['Ana', 'Ben'])), { bull: 3 })
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.deepEqual([g.phase, g.winnerId, g.throwerSeatId], ['throwing', null, 'Ana'])
  assert.ok(!g.events.some((e) => e.kind === 'won'))
})

test('a Shanghai wins at once, from behind and before getting in, and can be taken back', () => {
  let g = killer(['Ana', 'Ben'], 'pro')
  g = round(g, { 20: 3 }, 60, true)
  const shanghai = { type: 'round', round: { marks: {}, score: 0, started: false, shanghai: true } } as const
  assert.throws(() => run(g, 'Ana', shanghai), /not your turn/)
  g = run(g, 'Ben', shanghai)
  assert.deepEqual([g.phase, g.winnerId, viewFor(g, 'Ana').killer!.shanghai], ['over', 'side-2', true])
  g = run(g, 'Ben', { type: 'undo_round' })
  assert.deepEqual([g.phase, g.winnerId, g.throwerSeatId, card(g, 1).started, g.draft!.started], ['throwing', null, 'Ben', false, false])
  assert.equal(round(g, {}).phase, 'throwing')
})

test('team mates share a card, take turns and may mark for each other', () => {
  let g = killer(['Ana', 'Ben', 'Cas', 'Dee'], 'easy', true)
  g = round(g, { 20: 3 }, 0, false, 'Cas')
  assert.throws(() => round(g, {}, 0, false, 'Ana'), /not your turn/)
  g = round(g, {})
  assert.equal(g.throwerSeatId, 'Cas')
  assert.equal(card(g, 0).marks[20], 3)
  g = run(g, 'Dee', { type: 'undo_round' })
  assert.equal(g.throwerSeatId, 'Ben')
  g = round(round(g, {}), {})
  assert.equal(g.throwerSeatId, 'Dee')
})

test('the host marks for a side without a phone, which cannot play Battle Darts', () => {
  let g = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer')
  g = run(g, 'Ana', { type: 'add_player', name: 'Ben' })
  assert.throws(() => run(run(g, 'Ana', { type: 'set_game', game: 'battle' }), 'Ana', { type: 'start' }), /Ben needs a phone/)
  g = round(run(g, 'Ana', { type: 'start' }), {})
  assert.equal(viewFor(g, 'Ana').killer!.marking, true)
  g = round(g, { 20: 3 }, 0, false, 'Ana')
  assert.equal(card(g, 1).marks[20], 3)
})

test('only the host adds players, and a phone takes over when the host leaves', () => {
  let g = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer')
  g = run(g, 'Ana', { type: 'add_player', name: 'Ben' })
  for (const id of ['Cas', 'Dee']) g = joinGame(g, { id, name: id })
  assert.throws(() => run(g, 'Cas', { type: 'add_player', name: 'Eve' }), /Only the host/)
  g = run(run(g, 'Ana', { type: 'set_mode', mode: 'teams' }), 'Ana', { type: 'start' })
  g = run(g, 'Ana', { type: 'remove', seatId: 'Ana' })
  assert.deepEqual([g.hostSeatId, g.throwerSeatId, g.phase], ['Cas', 'Cas', 'throwing'])
})

test('Killer is one against one, or two equal teams of 2, 3 or 4', () => {
  const names = ['Ana', 'Ben', 'Cas', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ian']
  assert.throws(() => killer(names.slice(0, 1)), /two players/)
  assert.throws(() => killer(names.slice(0, 3)), /one against one/)
  for (const n of [2, 3, 5, 7]) assert.throws(() => killer(names.slice(0, n), 'easy', true), /same number/)
  for (const n of [4, 6, 8]) {
    const g = killer(names.slice(0, n), 'easy', true)
    assert.deepEqual(g.sides.map((s) => [s.name, s.seatIds.length]), [['Team 1', n / 2], ['Team 2', n / 2]])
  }
  assert.throws(() => killer(names, 'easy', true), /full/)
})

test('a big Killer lobby cannot be started as Battle Darts', () => {
  let g = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer')
  for (const id of ['Ben', 'Cas', 'Dee', 'Eve']) g = joinGame(g, { id, name: id })
  g = run(g, 'Ana', { type: 'set_game', game: 'battle' })
  assert.throws(() => run(g, 'Ana', { type: 'start' }), /up to 4/)
})

test('when a whole side leaves, the other wins', () => {
  const g = killer(['Ana', 'Ben'])
  assert.equal(run(g, 'Ben', { type: 'remove', seatId: 'Ben' }).winnerId, 'side-1')
})

test('each game refuses the other one\'s moves, and older saved games still open', () => {
  const g = killer(['Ana', 'Ben'])
  assert.throws(() => run(g, 'Ana', { type: 'submit', darts: [] }), /different game/)
  const { game, level, rounds, draft, ...old } = createGame('ABCDE', { id: 'Ana', name: 'Ana' })
  assert.equal(viewFor(upgrade(old as GameState), 'Ana').game, 'battle')
})
