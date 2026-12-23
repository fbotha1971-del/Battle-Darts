import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import { ROWS, type Marks } from '../shared/killer.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, () => 0.999) // Keeps seating order.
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

test('three marks open a number, and it scores until everyone has it open', () => {
  let g = killer(['Ana', 'Ben'])
  assert.throws(() => round(g, { 20: 2 }, 20), /only score/)
  g = round(g, { 20: 3 }, 40)
  assert.equal(card(g, 0).total, 40)
  g = round(g, { 20: 3 })
  assert.throws(() => round(g, {}, 20), /only score/)
  assert.throws(() => round(g, { 20: 1 }), /Three marks/)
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

test('team mates share a card, take turns and may mark for each other', () => {
  let g = killer(['Ana', 'Ben', 'Cas', 'Dee'], 'easy', true)
  g = round(g, { 20: 3 }, 0, false, 'Ben')
  assert.throws(() => round(g, {}, 0, false, 'Ana'), /not your turn/)
  g = round(g, {})
  assert.equal(g.throwerSeatId, 'Ben')
  assert.equal(card(g, 0).marks[20], 3)
  g = run(g, 'Cas', { type: 'undo_round' })
  assert.equal(g.throwerSeatId, 'Cas')
  g = round(round(g, {}), {})
  assert.equal(g.throwerSeatId, 'Dee')
})

test('the host marks for players without a phone, who cannot play Battle Darts', () => {
  let g = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer')
  g = joinGame(g, { id: 'Ben', name: 'Ben' })
  assert.throws(() => run(g, 'Ben', { type: 'add_player', name: 'Cas' }), /Only the host/)
  g = run(g, 'Ana', { type: 'add_player', name: 'Cas' })
  assert.throws(() => run(run(g, 'Ana', { type: 'set_game', game: 'battle' }), 'Ana', { type: 'start' }), /Cas needs a phone/)
  g = round(round(run(g, 'Ana', { type: 'start' }), {}), {})
  assert.equal(viewFor(g, 'Ana').killer!.marking, true)
  assert.throws(() => round(g, {}, 0, false, 'Ben'), /not your turn/)
  g = round(g, { 20: 3 }, 0, false, 'Ana')
  assert.equal(card(g, 2).marks[20], 3)
  // If the host leaves, someone with a phone takes over.
  assert.equal(run(g, 'Ana', { type: 'remove', seatId: 'Ana' }).hostSeatId, 'Ben')
})

test('a side that leaves stops counting', () => {
  let g = killer(['Ana', 'Ben', 'Cas'])
  g = round(round(g, { 20: 3 }), { 20: 3 }, 20)
  g = run(g, 'Cas', { type: 'remove', seatId: 'Cas' })
  assert.throws(() => round(g, {}, 20), /only score/)
  assert.equal(run(g, 'Ben', { type: 'remove', seatId: 'Ben' }).winnerId, 'side-1')
})

test('each game refuses the other one\'s moves, and older saved games still open', () => {
  const g = killer(['Ana', 'Ben'])
  assert.throws(() => run(g, 'Ana', { type: 'submit', darts: [] }), /different game/)
  const { game, level, rounds, draft, ...old } = createGame('ABCDE', { id: 'Ana', name: 'Ana' })
  assert.equal(viewFor(upgrade(old as GameState), 'Ana').game, 'battle')
})
