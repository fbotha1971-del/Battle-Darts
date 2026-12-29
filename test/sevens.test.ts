import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import type { Hit } from '../shared/sevens.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, () => 0.999) // Keeps seating order.
/** Ana's side goes first. In teams, first and third are partners. */
function sevens(names = ['Ana', 'Ben'], teams = false) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! }, 'sevens')
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  if (teams) g = run(g, names[0]!, { type: 'set_mode', mode: 'teams' })
  return run(g, names[0]!, { type: 'start' })
}
/** Plays turns for whoever is up, each a list of the darts that hit. */
const play = (g: GameState, ...turns: Hit[][]) =>
  turns.reduce<GameState>((g, hits) => run(g, g.throwerSeatId!, { type: 'hits', hits }), g)
const view = (g: GameState) => viewFor(g, null).sevens!
const totals = (g: GameState) => view(g).cards.map((c) => c.total)

test('each side goes for the same number in turn, and doubles and trebles count', () => {
  let g = play(sevens(), [1, 2, 3])
  assert.deepEqual([totals(g), g.throwerSeatId, view(g).number], [[6, 0], 'Ben', 1])
  g = play(g, [], [2])
  assert.deepEqual([totals(g), g.throwerSeatId, view(g).number], [[10, 0], 'Ben', 2])
})

test('missing the 3 halves the total, rounded up, and missing the 5 takes everything', () => {
  let g = play(sevens(), [1, 2], [1], [1], [1], [], [1])
  assert.deepEqual(totals(g), [3, 6]) // 5 halved, and 3 + 3.
  assert.equal(g.events.at(-2)!.penalty, 'halved')
  g = play(g, [], [], [], [1])
  assert.deepEqual(totals(g), [0, 11]) // Missing the 4 costs nothing.
})

test('most points wins only with a 7, and a side without one loses whatever its score', () => {
  const six = play(sevens(), [3, 3, 3], [1], [3], [1], [3], [1], [3], [1], [3], [1], [3], [1])
  const missed = play(six, [], [1])
  assert.ok(totals(missed)[0]! > totals(missed)[1]!)
  assert.deepEqual([missed.phase, missed.winnerId], ['over', 'side-2'])
  assert.equal(play(six, [1]).phase, 'throwing')
  assert.equal(play(six, [1], [3, 3]).winnerId, 'side-1')

  const even = play(sevens(), ...Array<Hit[]>(14).fill([1]))
  assert.deepEqual([even.phase, even.winnerId, view(even).result, even.events.at(-1)!.kind], ['over', null, 'tied', 'tied'])
})

test('points on the 6 count double', () => {
  const g = play(sevens(), ...Array<Hit[]>(10).fill([1]))
  assert.deepEqual(totals(play(g, [1, 2], [])), [51, 15])
})

test('when both sides miss the 7 they throw at it again, with equal turns, until one hits it', () => {
  let g = play(sevens(), ...Array<Hit[]>(12).fill([1]), [], [])
  assert.deepEqual([g.phase, g.throwerSeatId, view(g).number, view(g).round], ['throwing', 'Ana', 7, 8])
  assert.equal(g.events.at(-1)!.kind, 'replay')
  // Taking back the second miss also takes back the replay.
  const back = run(g, 'Ben', { type: 'undo_round' })
  assert.deepEqual([view(back).round, back.events.some((e) => e.kind === 'replay')], [7, false])
  assert.equal(play(back, [1]).winnerId, 'side-2')

  g = play(g, [], [])
  assert.equal(view(g).round, 9)
  assert.equal(play(g, [1]).phase, 'throwing')
  assert.equal(play(g, [1], []).winnerId, 'side-1')
  assert.equal(play(g, [], [1]).winnerId, 'side-2')
  assert.equal(play(g, [1], [2]).winnerId, 'side-2')
  assert.equal(view(play(g, [1], [1])).result, 'tied')
})

test('the sides take turns to start a rematch, whatever the draw says', () => {
  let g = sevens()
  for (const starter of ['Ben', 'Ana', 'Ben']) {
    g = play(g, ...Array<Hit[]>(14).fill([1]))
    g = run(run(g, 'Ana', { type: 'rematch' }), 'Ana', { type: 'start' })
    assert.equal(g.throwerSeatId, starter)
  }
})

test('the host does not always open for their team', () => {
  let g = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'sevens')
  for (const n of ['Ben', 'Cas', 'Dee']) g = joinGame(g, { id: n, name: n })
  g = run(g, 'Ana', { type: 'set_mode', mode: 'teams' })
  const openers = Array.from({ length: 200 }, () => act(g, 'Ana', { type: 'start' }, Math.random).throwerSeatId)
  assert.deepEqual([...new Set(openers)].sort(), ['Ana', 'Ben', 'Cas', 'Dee'])
})

test('the whole team throws at a number before the other team, and one hit is enough', () => {
  let g = sevens(['Ana', 'Ben', 'Cas', 'Dee'], true)
  const order: string[] = []
  for (const hits of [[1], [2], [1], [], [3], [], [], [1], [], [1], [], []] as Hit[][]) {
    order.push(g.throwerSeatId!)
    g = play(g, hits)
  }
  assert.deepEqual(order, ['Ana', 'Cas', 'Ben', 'Dee', 'Ana', 'Cas', 'Ben', 'Dee', 'Ana', 'Cas', 'Ben', 'Dee'])
  // Cas saved the 3 for team one. Team two had 1 + 2 and missed it.
  assert.deepEqual(totals(g), [12, 2])
  assert.equal(view(g).number, 4)
  assert.deepEqual(view(g).nextSeatIds, ['Cas'])
})

test('the penalty waits for the last thrower, and is taken back with that throw', () => {
  let g = play(sevens(['Ana', 'Ben', 'Cas', 'Dee'], true), [3], [3], [], [], [], [], [], [])
  g = play(g, [])
  assert.deepEqual([totals(g)[0], g.throwerSeatId], [6, 'Cas'])
  g = play(g, [])
  assert.equal(totals(g)[0], 3)
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.deepEqual([totals(g)[0], g.throwerSeatId, g.throwDraft], [6, 'Cas', []])
  assert.ok(!g.events.some((e) => e.kind === 'penalty'))
  assert.equal(totals(play(g, [1]))[0], 9)
})

test('the last throw can be changed after the end', () => {
  let g = play(sevens(), ...Array<Hit[]>(13).fill([1]), [])
  assert.equal(g.winnerId, 'side-1')
  g = run(g, 'Ben', { type: 'undo_round' })
  assert.deepEqual([g.phase, g.throwerSeatId, view(g).number], ['throwing', 'Ben', 7])
  assert.equal(play(g, [2]).winnerId, 'side-2')
})

test('a partner leaving never stalls the number or lets someone throw twice', () => {
  const g = play(sevens(['Ana', 'Ben', 'Cas', 'Dee'], true), [1])
  // Cas was up last, so the go is over.
  let left = run(g, 'Cas', { type: 'remove', seatId: 'Cas' })
  assert.deepEqual([left.throwerSeatId, view(left).number], ['Ben', 1])
  left = play(left, [], [], [1])
  assert.deepEqual([left.throwerSeatId, view(left).number], ['Ben', 2])

  // Ana left after throwing: Cas still goes, and nobody inherits Ana's throw.
  left = run(g, 'Ana', { type: 'remove', seatId: 'Ana' })
  assert.equal(left.throwerSeatId, 'Cas')
  assert.throws(() => run(left, 'Cas', { type: 'undo_round' }), RuleError)

  // The very last throw of the game can be the one that never comes.
  let end = play(sevens(['Ana', 'Ben', 'Cas', 'Dee'], true), ...Array<Hit[]>(27).fill([1]))
  assert.equal(end.throwerSeatId, 'Dee')
  end = run(end, 'Dee', { type: 'remove', seatId: 'Dee' })
  assert.deepEqual([end.phase, end.winnerId], ['over', 'side-1'])
})

test('a skipped turn counts as three misses and can be taken back', () => {
  let g = play(sevens(), [1], [1], [1], [1], [1])
  g = run(g, 'Ana', { type: 'host_skip' })
  assert.deepEqual([totals(g), g.throwerSeatId], [[6, 2], 'Ana'])
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.deepEqual([totals(g), g.throwerSeatId], [[6, 3], 'Ben'])
  assert.ok(!g.events.some((e) => e.kind === 'skipped'))
})

test('wrong entries and other people\'s turns are refused, and a rematch starts fresh', () => {
  const g = sevens()
  for (const hits of [[4], [0], [1, 1, 1, 1], ['1'], 3, null]) {
    assert.throws(() => run(g, 'Ana', { type: 'hits', hits: hits as Hit[] }), RuleError, String(hits))
  }
  assert.throws(() => run(g, 'Ben', { type: 'hits', hits: [1] }), /not your turn/)
  assert.throws(() => run(g, 'Ana', { type: 'bat', runs: 6 }), /different game/)
  assert.equal(run(play(g, [1]), 'Ana', { type: 'remove', seatId: 'Ana' }).winnerId, 'side-2')

  let again = play(g, ...Array<Hit[]>(14).fill([1]))
  again = run(run(again, 'Ana', { type: 'rematch' }), 'Ana', { type: 'start' })
  assert.deepEqual([totals(again), view(again).number], [[0, 0], 1])
  const { throws, throwDraft, ...old } = createGame('ABCDE', { id: 'Ana', name: 'Ana' })
  assert.deepEqual(upgrade(old as GameState).throws, [])
})
