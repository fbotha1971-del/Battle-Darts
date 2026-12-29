import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import { canFinish } from '../shared/x01.ts'

const run = (g: GameState, who: string, action: Action) => act(g, who, action, () => 0.999) // Keeps seating order.
/** In teams, players alternate: first and third are partners. */
function x01(start: '501' | '301', names = ['Ana', 'Ben'], teams = false) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! }, start)
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  if (teams) g = run(g, names[0]!, { type: 'set_mode', mode: 'teams' })
  return run(g, names[0]!, { type: 'start' })
}
const score = (g: GameState, n: number, double?: boolean, who = g.throwerSeatId!) =>
  run(g, who, { type: 'visit', score: n, double })
const left = (g: GameState) => viewFor(g, null).x01!.left
/** Ana scores each of these, and Ben misses in between. */
const ana = (g: GameState, ...scores: number[]) => scores.reduce((g, n) => score(score(g, n), 0), g)

test('both games count down from their number, and a double to zero wins', () => {
  assert.deepEqual(left(x01('501')), [501, 501])
  let g = ana(x01('301'), 180, 81)
  assert.deepEqual(left(g), [40, 301])
  assert.throws(() => score(g, 40), /last dart a double/)
  g = score(g, 40, true)
  assert.deepEqual([g.phase, g.winnerId, left(g)], ['over', 'side-1', [0, 301]])
})

test('below zero, on 1, or zero without a double is a bust, and the turn passes', () => {
  const g = ana(x01('301'), 180, 81)
  for (const [n, double] of [[41, true], [180, true], [39, true], [40, false]] as const) {
    const after = score(g, n, double)
    assert.deepEqual([after.phase, left(after)[0], after.throwerSeatId], ['throwing', 40, 'Ben'], `${n}`)
  }
  assert.equal(left(score(g, 38))[0], 2)
  assert.equal(left(run(g, 'Ana', { type: 'visit', score: 0, bust: true }))[0], 40)
})

test('which scores can end on a double matches every combination of three darts', () => {
  const singles = [0, 25, ...Array.from({ length: 20 }, (_, i) => i + 1)]
  const doubles = [50, ...Array.from({ length: 20 }, (_, i) => 2 * (i + 1))]
  const any = [...singles, ...doubles, ...Array.from({ length: 20 }, (_, i) => 3 * (i + 1))]
  const finishes = new Set<number>()
  const totals = new Set<number>()
  for (const a of any) for (const b of any) {
    for (const c of doubles) finishes.add(a + b + c)
    for (const c of any) totals.add(a + b + c)
  }
  const g = x01('501')
  for (let n = 0; n <= 180; n++) {
    assert.equal(canFinish(n), finishes.has(n), `finish ${n}`)
    if (totals.has(n)) score(g, n)
    else assert.throws(() => score(g, n), /can't score/, `score ${n}`)
  }
  // 159 to zero can't have ended on a double, whatever the player says.
  assert.equal(left(score(ana(x01('301'), 142), 159, true))[0], 159)
})

test('impossible entries and other people\'s turns are refused', () => {
  const g = x01('501')
  for (const n of [-1, 181, 1.5, '60', null, undefined]) assert.throws(() => score(g, n as number), RuleError, String(n))
  assert.throws(() => score(g, 60, undefined, 'Ben'), /not your turn/)
  assert.throws(() => run(g, 'Ana', { type: 'submit', darts: [] }), /different game/)
  assert.throws(() => run(g, 'Ana', { type: 'round', round: { marks: {}, score: 0, started: true } }), /different game/)
  const killer = run(run(joinGame(createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer'), { id: 'Ben', name: 'Ben' }),
    'Ana', { type: 'start' }), 'Ana', { type: 'host_skip' })
  assert.throws(() => score(killer, 60), /different game/)
})

test('the last round can be taken back and corrected, even the winning one', () => {
  let g = score(x01('501'), 100)
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.deepEqual([left(g)[0], g.throwerSeatId, viewFor(g, 'Ana').x01!.draft], [501, 'Ana', { score: 100, bust: false }])
  g = score(g, 60)
  assert.equal(g.visitDraft, null)

  g = score(ana(x01('301'), 180, 81), 40, true)
  g = run(g, 'Ana', { type: 'undo_round' })
  assert.deepEqual([g.phase, g.winnerId, left(g)[0]], ['throwing', null, 40])
  assert.ok(!g.events.some((e) => e.kind === 'won'))
  assert.equal(left(score(g, 40, false))[0], 40)
})

test('teams share a total and take turns, and the host scores for players without a phone', () => {
  let g = x01('501', ['Ana', 'Ben', 'Cas', 'Dee'], true)
  g = score(score(g, 60), 0)
  assert.equal(g.throwerSeatId, 'Cas')
  assert.equal(left(score(g, 41))[0], 400)
  assert.throws(() => x01('501', ['Ana', 'Ben', 'Cas']), /one against one/)

  g = run(createGame('ABCDE', { id: 'Ana', name: 'Ana' }, '301'), 'Ana', { type: 'add_player', name: 'Ben' })
  g = score(run(g, 'Ana', { type: 'start' }), 0)
  assert.deepEqual(left(score(g, 100, undefined, 'Ana')), [301, 201])
})

test('a rematch starts fresh, a side that leaves loses, and older saved games still open', () => {
  let g = score(ana(x01('301'), 180, 81), 40, true)
  g = run(run(g, 'Ana', { type: 'rematch' }), 'Ana', { type: 'start' })
  assert.deepEqual(left(g), [301, 301])
  // Ana started the first game, so Ben starts this one and is listed first.
  assert.equal(g.throwerSeatId, 'Ben')
  assert.equal(run(g, 'Ben', { type: 'remove', seatId: 'Ben' }).winnerId, 'side-2')
  const { visits, visitDraft, ...old } = createGame('ABCDE', { id: 'Ana', name: 'Ana' }, 'killer')
  assert.deepEqual(upgrade(old as GameState).visits, [])
})
