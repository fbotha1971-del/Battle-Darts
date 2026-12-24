import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import type { Hit } from '../shared/sevens.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, () => 0.999) // Keeps seating order.
/** Ana's side bats first. In teams, players alternate: first and third are partners. */
function kricket(names = ['Ana', 'Ben'], teams = false) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! }, 'kricket')
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  if (teams) g = run(g, names[0]!, { type: 'set_mode', mode: 'teams' })
  return run(g, names[0]!, { type: 'start' })
}
/** Plays turns for whoever is up: a number is runs, a list is bowling hits. */
const play = (g: GameState, ...turns: (number | Hit[])[]) =>
  turns.reduce<GameState>(
    (g, t) => run(g, g.throwerSeatId!, typeof t === 'number' ? { type: 'bat', runs: t } : { type: 'bowl', hits: t }),
    g,
  )
const match = (g: GameState) => viewFor(g, null).kricket!.match
const score = (g: GameState) => match(g).innings.map((i) => [i.runs, i.wickets])

test('singles, doubles and trebles take one, two and three wickets, in order', () => {
  let g = play(kricket(), 60, [1, 2, 3])
  assert.deepEqual(score(g), [[60, 6], [0, 0]])
  assert.deepEqual(g.events.at(-1)!.wickets, [1, 2, 3, 4, 5, 6])
  g = play(g, 41, [])
  assert.deepEqual([score(g)[0], g.throwerSeatId], [[101, 6], 'Ana'])
})

test('ten wickets swap the sides, and the new batsman throws first', () => {
  const g = play(kricket(), 60, [3, 3, 3], 40)
  assert.equal(match(g).current, 0)
  // A treble on 10 takes only the wicket that is left.
  const swapped = play(g, [3])
  assert.deepEqual([score(swapped)[0], match(swapped).current, swapped.throwerSeatId], [[100, 10], 1, 'Ben'])
  assert.deepEqual(swapped.events.at(-1)!.kind, 'innings')
  assert.deepEqual(score(play(swapped, 26, [1])), [[100, 10], [26, 1]])
})

test('passing the runs wins at once, being bowled out short loses, and level is a tie', () => {
  const g = play(kricket(), 60, [3, 3, 3], 40, [1], 80, [3, 3, 3])
  const passed = play(g, 21)
  assert.deepEqual([passed.phase, passed.winnerId], ['over', 'side-2'])
  const level = play(g, 20)
  assert.equal(level.phase, 'throwing')
  const tied = play(level, [1])
  assert.deepEqual([tied.phase, tied.winnerId, match(tied).result, tied.events.at(-1)!.kind], ['over', null, 'tied', 'tied'])
  assert.equal(play(g, 19, [1]).winnerId, 'side-1')
})

test('impossible entries, the wrong job and other people\'s turns are refused', () => {
  const g = kricket()
  for (const n of [-1, 181, 179, 1.5, '60', null]) {
    assert.throws(() => run(g, 'Ana', { type: 'bat', runs: n as number }), RuleError, String(n))
  }
  assert.throws(() => run(g, 'Ben', { type: 'bat', runs: 60 }), /not your turn/)
  assert.throws(() => run(g, 'Ana', { type: 'bowl', hits: [1] }), /batting/)
  assert.throws(() => run(g, 'Ana', { type: 'visit', score: 60 }), /different game/)
  const bowling = play(g, 60)
  assert.throws(() => run(bowling, 'Ben', { type: 'bat', runs: 60 }), /bowling/)
  for (const hits of [[4], [0], [1, 1, 1, 1], ['1'], 3, null]) {
    assert.throws(() => run(bowling, 'Ben', { type: 'bowl', hits: hits as Hit[] }), RuleError, String(hits))
  }
  assert.throws(() => play(bowling, [3, 3, 3], 0, [1, 1]), /already all out/)
})

test('any last round can be taken back, across the swap and after the end', () => {
  let g = play(kricket(), 60, [3, 3, 3], 40, [1])
  g = run(g, 'Ben', { type: 'undo_round' })
  assert.deepEqual([score(g)[0], match(g).current, g.throwerSeatId, g.deliveryDraft], [[100, 9], 0, 'Ben', { wickets: 1, hits: [1] }])
  assert.ok(!g.events.some((e) => e.kind === 'innings'))
  g = play(g, [], 5, [1])
  assert.equal(score(g)[0]![0], 105)

  for (const [runs, last] of [[180, null], [105, [1]]] as const) {
    let end = play(g, runs === 180 ? 180 : 100, ...(last ? [[3, 3, 3], 5, [1]] as (number | Hit[])[] : []))
    assert.equal(end.phase, 'over')
    end = run(end, 'Ana', { type: 'undo_round' })
    assert.deepEqual([end.phase, end.winnerId], ['throwing', null])
    assert.ok(!end.events.some((e) => e.kind === 'won' || e.kind === 'tied'))
  }
})

test('team mates take turns through the swap, and the host plays for someone without a phone', () => {
  let g = kricket(['Ana', 'Ben', 'Cas', 'Dee'], true)
  const order: string[] = []
  for (const t of [60, [3, 3, 3], 40, [1], 20, [], 20]) {
    order.push(g.throwerSeatId!)
    g = play(g, t as number)
  }
  assert.deepEqual(order, ['Ana', 'Ben', 'Cas', 'Dee', 'Ben', 'Ana', 'Dee'])

  g = run(createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'kricket'), 'Ana', { type: 'add_player', name: 'Ben' })
  g = play(run(g, 'Ana', { type: 'start' }), 60)
  assert.equal(viewFor(g, 'Ana').kricket!.marking, true)
  assert.deepEqual(score(run(g, 'Ana', { type: 'bowl', hits: [2] }))[0], [60, 2])
})

test('a skipped turn keeps the match going, a rematch starts fresh, and leaving loses', () => {
  let g = run(play(kricket(), 60), 'Ana', { type: 'host_skip' })
  assert.deepEqual([g.throwerSeatId, score(g)[0]], ['Ana', [60, 0]])
  assert.equal(run(g, 'Ana', { type: 'remove', seatId: 'Ana' }).winnerId, 'side-2')
  g = play(run(g, 'Ana', { type: 'host_skip' }), [3, 3, 3], 0, [1], 61)
  g = run(run(g, 'Ana', { type: 'rematch' }), 'Ana', { type: 'start' })
  assert.deepEqual(score(g), [[0, 0], [0, 0]])
  const { deliveries, deliveryDraft, ...old } = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, '501')
  assert.deepEqual(upgrade(old as GameState).deliveries, [])
})

test('a phone on the previous version can still send how many wickets fell', () => {
  const old = (g: GameState, wickets: number) => run(g, 'Ben', { type: 'bowl', wickets } as unknown as Action)
  const g = old(play(kricket(), 60), 9)
  assert.deepEqual(score(g)[0], [60, 9])
  assert.throws(() => old(play(g, 0), 2), /Only 1 left/)
  assert.throws(() => old(play(kricket(), 60), 10), /0 to 9/)
})
