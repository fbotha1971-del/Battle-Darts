import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createGame, joinGame, type Action, type GameName, type GameState } from '../shared/game.ts'
import { resultsOf } from '../shared/results.ts'

const random = () => 0.5

function started(game: GameName, names = ['Ana', 'Ben']): GameState {
  let state = createGame('BCDFG', { id: names[0]!, name: names[0]! }, game)
  for (const name of names.slice(1)) state = joinGame(state, { id: name, name })
  if (names.length > 2) state = act(state, names[0]!, { type: 'set_mode', mode: 'teams' }, random)
  return act(state, names[0]!, { type: 'start' }, random)
}

/** Whoever is up plays the next move. */
const play = (state: GameState, ...actions: Action[]) =>
  actions.reduce((s, action) => act(s, s.throwerSeatId!, action, random), state)

const of = (state: GameState, name: string) => resultsOf(state).find((r) => r.name === name)!

test('301: a bust is a turn that scores nothing, and the score is what was left', () => {
  const start = started('301')
  const first = start.throwerSeatId!
  const second = first === 'Ana' ? 'Ben' : 'Ana'
  const visit = (score: number, double?: boolean): Action => ({ type: 'visit', score, double })
  const end = play(start, visit(180), visit(100), visit(121, false), visit(60), visit(121, true))
  assert.equal(end.phase, 'over')
  assert.deepEqual(of(end, first), {
    seatId: first, name: first, side: 0, outcome: 'won', score: 0, points: 301, turns: 3, wickets: 0,
  })
  const loser = of(end, second)
  assert.deepEqual([loser.outcome, loser.score, loser.points, loser.turns], ['lost', 141, 160, 2])
})

test('Kricket: runs and wickets go to whoever threw, and equal runs are a tie', () => {
  const bowl: Action = { type: 'bowl', hits: [3, 3, 3] }
  const last: Action = { type: 'bowl', hits: [1] }
  const bat = (runs: number): Action => ({ type: 'bat', runs })
  const end = play(started('kricket'), bat(60), bowl, bat(40), last, bat(100), bowl, bat(0), last)
  assert.equal(end.phase, 'over')
  for (const r of resultsOf(end)) {
    assert.deepEqual([r.outcome, r.score, r.points, r.turns, r.wickets], ['tied', 100, 100, 2, 10])
  }
})

test("7's in teams: partners share the final score but not the points", () => {
  let state = started('sevens', ['Ana', 'Ben', 'Cas', 'Dee'])
  const good = state.throwerSeatId!
  while (state.phase !== 'over') state = play(state, { type: 'hits', hits: state.throwerSeatId === good ? [1] : [] })
  const mine = of(state, good)
  const results = resultsOf(state)
  const partner = results.find((r) => r.side === mine.side && r.seatId !== good)!
  // 1 to 7 once each, and the 6 counts double.
  assert.deepEqual([mine.outcome, mine.score, mine.points], ['won', 34, 34])
  assert.deepEqual([partner.outcome, partner.score, partner.points], ['won', 34, 0])
  assert.ok(results.filter((r) => r.side !== mine.side).every((r) => r.outcome === 'lost' && r.score === 0))
})

test('Battle Darts: numbers knocked out and numbers left', () => {
  const start = started('battle')
  const thrower = start.throwerSeatId!
  const other = start.sides.find((s) => !s.seatIds.includes(thrower))!
  const darts = other.numbers.map((number) => ({ number, multiplier: 3 as const }))
  const end = act(play(start, { type: 'submit', darts }), other.seatIds[0]!, { type: 'confirm' }, random)
  assert.equal(end.turn, 1)
  const winner = of(end, thrower)
  assert.deepEqual([winner.outcome, winner.score, winner.points], ['won', 3, 3])
  assert.deepEqual([of(end, other.name).score, of(end, other.name).points], [0, 0])
})

test('no result while playing, or when the others leave before anyone throws', () => {
  const start = started('killer')
  assert.deepEqual(resultsOf(start), [])
  const left = act(start, 'Ben', { type: 'remove', seatId: 'Ben' }, random)
  assert.equal(left.phase, 'over')
  assert.deepEqual(resultsOf(left), [])
  const later = play(start, { type: 'round', round: { marks: { 20: 3 }, score: 60, started: true } })
  const end = act(later, 'Ben', { type: 'remove', seatId: 'Ben' }, random)
  assert.equal(of(end, 'Ana').outcome, 'won')
  assert.deepEqual(resultsOf(end).map((r) => r.points).sort(), [0, 60])
})
