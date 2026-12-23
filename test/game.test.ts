import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  act, closedBy, createGame, joinGame, left, RuleError, viewFor,
  type Action, type Dart, type GameState,
} from '../shared/game.ts'

const S = (number: number): Dart => ({ number, multiplier: 1 })
const D = (number: number): Dart => ({ number, multiplier: 2 })
const T = (number: number): Dart => ({ number, multiplier: 3 })
const MISS = S(0)

/** Small seeded generator, so failures repeat. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
const random = seeded(7)

function lobby(...names: string[]) {
  let g = createGame('ABCDE', { id: names[0]!, name: names[0]! })
  for (const n of names.slice(1)) g = joinGame(g, { id: n, name: n })
  return g
}

/** A started solo game with known numbers: first to throw has 1-3, next 4-6, and so on. */
function solo(count = 2) {
  const g = act(lobby(...['Ana', 'Ben', 'Cas', 'Dee'].slice(0, count)), 'Ana', { type: 'start' }, random)
  g.sides.forEach((s, i) => (s.numbers = [1, 2, 3].map((n) => n + i * 3)))
  return g
}
const seat = (g: GameState, i: number) => g.sides[i]!.seatIds[0]!
const run = (g: GameState, who: string, action: Action) => act(g, who, action, random)
const throws = (g: GameState, ...darts: Dart[]) => run(g, g.throwerSeatId!, { type: 'submit', darts })

test('two singles, a double or a treble close a number; the bull never does', () => {
  assert.deepEqual(closedBy([S(7), S(7), S(3)]), [7])
  assert.deepEqual(closedBy([D(7), S(3), MISS]), [7])
  assert.deepEqual(closedBy([T(7), D(8), T(9)]), [7, 8, 9])
  assert.deepEqual(closedBy([S(7), S(8), S(9)]), [])
  assert.deepEqual(closedBy([{ number: 25, multiplier: 2 }, S(25), MISS]), [])
})

test('every player gets three numbers and nobody shares one', () => {
  for (let i = 0; i < 200; i++) {
    const g = act(lobby('Ana', 'Ben', 'Cas', 'Dee'), 'Ana', { type: 'start' }, seeded(i))
    const all = g.sides.flatMap((s) => s.numbers)
    assert.equal(all.length, 12)
    assert.equal(new Set(all).size, 12)
    assert.ok(all.every((n) => n >= 1 && n <= 20))
  }
})

test('an empty number goes green for the thrower only, and the turn passes', () => {
  let g = solo()
  const [a, b] = [seat(g, 0), seat(g, 1)]
  g = throws(g, S(20), S(20), MISS)
  assert.equal(viewFor(g, a).marks[20], 'closed')
  assert.equal(viewFor(g, b).marks[20], undefined)
  assert.equal(g.throwerSeatId, b)
})

test('single hits do not carry over to the next turn', () => {
  let g = solo()
  g = throws(g, S(4), MISS, MISS)
  g = throws(g, MISS, MISS, MISS)
  g = throws(g, S(4), MISS, MISS)
  assert.equal(left(g.sides[1]!), 3)
})

test('an opponent number turns gold only after its owner confirms', () => {
  let g = solo()
  const [a, b] = [seat(g, 0), seat(g, 1)]
  g = throws(g, T(4), MISS, MISS)
  assert.equal(g.phase, 'confirming')
  assert.equal(viewFor(g, a).marks[4], undefined)
  assert.throws(() => run(g, a, { type: 'confirm' }), RuleError)
  g = run(g, b, { type: 'confirm' })
  assert.equal(viewFor(g, a).marks[4], 'taken')
  assert.equal(viewFor(g, b).marks[4], 'lost')
  assert.equal(left(g.sides[1]!), 2)
  assert.equal(g.throwerSeatId, b)
})

test('closing your own number costs that number and nothing more', () => {
  let g = solo()
  const a = seat(g, 0)
  g = throws(g, D(1), MISS, MISS)
  assert.equal(viewFor(g, a).marks[1], 'lost')
  assert.equal(left(g.sides[0]!), 2)
  assert.equal(g.phase, 'throwing')
})

test('a number you close on yourself turns gold for every opponent, and only that one', () => {
  let g = solo(3)
  const [a, b, c] = [seat(g, 0), seat(g, 1), seat(g, 2)]
  g = throws(g, D(1), MISS, MISS)
  for (const viewer of [b, c]) {
    const view = viewFor(g, viewer)
    assert.equal(view.marks[1], 'taken')
    assert.equal(view.marks[2], undefined)
    assert.equal(view.events.find((e) => e.kind === 'own')!.number, 1)
  }
  assert.equal(viewFor(g, a).marks[1], 'lost')
  assert.deepEqual(viewFor(g, null).marks, {})

  // Hitting it again changes nothing.
  g = throws(g, D(1), MISS, MISS)
  assert.equal(viewFor(g, b).marks[1], 'taken')
  assert.equal(g.events.at(-1)!.kind, 'nothing')

  // A number knocked out by an opponent stays between the two of them.
  g = run(throws(g, D(4), MISS, MISS), b, { type: 'confirm' })
  assert.equal(viewFor(g, c).marks[4], 'taken')
  assert.equal(viewFor(g, a).marks[4], undefined)
})

test('in teams, both opponents see gold and both partners see it lost', () => {
  let g = run(lobby('Ana', 'Ben', 'Cas', 'Dee'), 'Ana', { type: 'set_mode', mode: 'teams' })
  g = run(g, 'Ana', { type: 'start' })
  const [x, y] = g.sides
  const n = x!.numbers[0]!
  g = throws(g, D(n), MISS, MISS)
  for (const id of x!.seatIds) assert.equal(viewFor(g, id).marks[n], 'lost')
  for (const id of y!.seatIds) assert.equal(viewFor(g, id).marks[n], 'taken')
})

test('losing your last number to yourself puts you out', () => {
  let g = solo(3)
  g = throws(g, D(1), D(2), D(3))
  assert.equal(g.phase, 'throwing')
  assert.equal(viewFor(g, null).sides[0]!.out, true)
  g = throws(g, MISS, MISS, MISS)
  g = throws(g, MISS, MISS, MISS)
  assert.equal(g.throwerSeatId, seat(g, 1), 'the eliminated player is passed over')
})

test('last one standing wins, even if the winning turn hits their own last number', () => {
  let g = solo()
  const b = seat(g, 1)
  g.sides[0]!.lost = [1, 2]
  g.sides[1]!.lost = [4, 5]
  g = run(throws(g, D(3), D(6), MISS), b, { type: 'confirm' })
  assert.equal(g.phase, 'over')
  assert.equal(g.winnerId, g.sides[0]!.id)
})

test('one turn can hit two owners, and both must confirm', () => {
  let g = solo(3)
  g = throws(g, D(4), D(7), MISS)
  g = run(g, seat(g, 1), { type: 'confirm' })
  assert.equal(g.phase, 'confirming')
  assert.equal(left(g.sides[1]!), 3, 'nothing counts until everyone has confirmed')
  g = run(g, seat(g, 2), { type: 'confirm' })
  assert.equal(left(g.sides[1]!), 2)
  assert.equal(left(g.sides[2]!), 2)
})

test('a dispute can be corrected by the thrower', () => {
  let g = solo()
  const [a, b] = [seat(g, 0), seat(g, 1)]
  g = run(throws(g, T(4), MISS, MISS), b, { type: 'dispute' })
  assert.throws(() => run(g, b, { type: 'correct' }), RuleError)
  g = run(g, a, { type: 'correct' })
  assert.deepEqual(viewFor(g, a).pending!.darts, [T(4), MISS, MISS])
  assert.equal(viewFor(g, b).pending!.darts, null)
  g = throws(g, S(4), MISS, MISS)
  assert.equal(left(g.sides[1]!), 3)
  assert.equal(g.throwerSeatId, b)
})

test('a disputed turn is void only when both agree', () => {
  let g = solo()
  const [a, b] = [seat(g, 0), seat(g, 1)]
  g = run(throws(g, T(4), T(20), MISS), b, { type: 'dispute' })
  assert.throws(() => run(g, b, { type: 'agree_void' }), RuleError)
  g = run(g, a, { type: 'propose_void' })
  g = run(g, b, { type: 'agree_void' })
  assert.equal(left(g.sides[1]!), 3)
  assert.deepEqual(viewFor(g, a).marks[20], undefined)
  assert.equal(g.throwerSeatId, b)
})

test('the thrower can stand by the darts and the owner is asked again', () => {
  let g = solo()
  const [a, b] = [seat(g, 0), seat(g, 1)]
  g = run(run(throws(g, T(4), MISS, MISS), b, { type: 'dispute' }), a, { type: 'stand_by' })
  assert.equal(g.phase, 'confirming')
  assert.equal(left(run(g, b, { type: 'confirm' }).sides[1]!), 2)
})

test('teams share numbers and take turns throwing', () => {
  let g = lobby('Ana', 'Ben', 'Cas', 'Dee')
  g = run(g, 'Ana', { type: 'set_mode', mode: 'teams' })
  g = run(g, 'Ana', { type: 'start' })
  assert.equal(g.sides.length, 2)
  const [x, y] = g.sides
  const order: string[] = []
  for (let i = 0; i < 5; i++) {
    order.push(g.throwerSeatId!)
    g = throws(g, MISS, MISS, MISS)
  }
  assert.deepEqual(order, [x!.seatIds[0], y!.seatIds[0], x!.seatIds[1], y!.seatIds[1], x!.seatIds[0]])
  assert.deepEqual(viewFor(g, x!.seatIds[0]!).marks, viewFor(g, x!.seatIds[1]!).marks)
})

/** Ana and Ben on phones, one in each team, with partners typed in by name. */
function twoPhones() {
  let g = run(lobby('Ana', 'Ben'), 'Ana', { type: 'set_mode', mode: 'teams' })
  g = run(g, 'Ana', { type: 'add_player', name: 'Cas' })
  return run(g, 'Ben', { type: 'add_player', name: 'Dee' })
}

test('two phones can play a team game, with partners typed in', () => {
  let g = twoPhones()
  assert.deepEqual(g.seats.map((s) => [s.name, s.team]), [['Ana', 0], ['Ben', 1], ['Cas', 0], ['Dee', 1]])
  assert.throws(() => run(g, 'Ben', { type: 'add_player', name: 'Eve' }), /already has two/)
  g = run(g, 'Ana', { type: 'start' })
  const phones = g.sides.map((s) => s.seatIds[0]!)
  const threw: string[] = []
  for (let i = 0; i < 4; i++) {
    threw.push(g.seats.find((s) => s.id === g.throwerSeatId)!.name)
    assert.throws(() => run(g, phones[1 - (i % 2)]!, { type: 'submit', darts: [MISS, MISS, MISS] }), /not your turn/)
    g = run(g, phones[i % 2]!, { type: 'submit', darts: [MISS, MISS, MISS] })
  }
  assert.deepEqual([...threw].sort(), ['Ana', 'Ben', 'Cas', 'Dee'])

  const target = g.sides[1]!.numbers[0]!
  g = run(g, phones[0]!, { type: 'submit', darts: [D(target), MISS, MISS] })
  g = run(g, phones[1]!, { type: 'confirm' })
  assert.equal(left(g.sides[1]!), 2)
})

test('each phone manages only its own typed-in partner, and every team needs a phone', () => {
  const g = twoPhones()
  const [cas, dee] = [g.seats[2]!.id, g.seats[3]!.id]
  assert.throws(() => run(g, 'Ben', { type: 'remove', seatId: cas }), /Only the host/)
  assert.equal(run(g, 'Ben', { type: 'remove', seatId: dee }).seats.length, 3)
  assert.throws(() => run(lobby('Ana', 'Ben'), 'Ana', { type: 'add_player', name: 'Cas' }), /needs a phone/)

  let bad = run(g, 'Ana', { type: 'set_team', seatId: 'Ben', team: 0 })
  bad = run(bad, 'Ana', { type: 'set_team', seatId: cas, team: 1 })
  assert.throws(() => run(bad, 'Ana', { type: 'start' }), /Team 2 needs a phone/)
  assert.throws(() => run(run(g, 'Ana', { type: 'set_mode', mode: 'solo' }), 'Ana', { type: 'start' }), /needs a phone/)
})

test('a team is out when its only phone leaves', () => {
  let g = run(twoPhones(), 'Ana', { type: 'start' })
  g = run(g, 'Ben', { type: 'remove', seatId: 'Ben' })
  assert.equal(g.phase, 'over')
  assert.equal(g.sides.find((s) => s.id === g.winnerId)!.name, 'Ana & Cas')
})

test('uneven teams and single players cannot start; only the host can', () => {
  assert.throws(() => run(lobby('Ana'), 'Ana', { type: 'start' }), RuleError)
  assert.throws(() => run(lobby('Ana', 'Ben'), 'Ben', { type: 'start' }), RuleError)
  let g = run(lobby('Ana', 'Ben', 'Cas', 'Dee'), 'Ana', { type: 'set_mode', mode: 'teams' })
  g = run(g, 'Dee', { type: 'set_team', seatId: 'Dee', team: 0 })
  assert.throws(() => run(g, 'Ana', { type: 'start' }), RuleError)
})

test('the host can skip a missing thrower and confirm for a missing owner', () => {
  let g = solo()
  const skipped = run(g, 'Ana', { type: 'host_skip' })
  assert.equal(skipped.throwerSeatId, seat(g, 1))
  g = run(throws(g, T(4), MISS, MISS), 'Ana', { type: 'host_skip' })
  assert.equal(left(g.sides[1]!), 2)
  assert.throws(() => run(g, 'Ben', { type: 'host_skip' }), RuleError)
})

test('leaving hands on the turn, the host role and pending hits', () => {
  let g = solo(3)
  g = run(g, 'Ana', { type: 'remove', seatId: 'Ana' })
  assert.notEqual(g.hostSeatId, 'Ana')
  assert.notEqual(g.throwerSeatId, 'Ana')
  assert.equal(g.phase, 'throwing')

  g = solo(3)
  g = throws(g, T(4), MISS, MISS)
  const owner = seat(g, 1)
  g = run(g, owner, { type: 'remove', seatId: owner })
  assert.equal(g.phase, 'throwing', 'nobody is left to wait for')

  g = solo(2)
  g = run(g, 'Ben', { type: 'remove', seatId: 'Ben' })
  assert.equal(g.phase, 'over')
  assert.equal(g.sides.find((s) => s.id === g.winnerId)!.name, 'Ana')
})

test('bad darts are refused', () => {
  const g = solo()
  for (const darts of [[], [S(1)], [T(25), MISS, MISS], [S(21), MISS, MISS], [D(0), MISS, MISS], 'x']) {
    assert.throws(() => throws(g, ...(darts as Dart[])), RuleError)
  }
})

test('a rematch goes back to the lobby with the same players', () => {
  let g = solo()
  g = run(g, 'Ben', { type: 'remove', seatId: 'Ben' })
  g = run(g, 'Ana', { type: 'rematch' })
  assert.equal(g.phase, 'lobby')
  assert.deepEqual(g.seats.map((s) => s.name), ['Ana'])
})

test('no view ever leaks a number the player should not know', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = seeded(seed)
    const teams = seed % 3 === 0
    let g = lobby('Ana', 'Ben', 'Cas', 'Dee')
    if (teams) g = run(g, 'Ana', { type: 'set_mode', mode: 'teams' })
    g = act(g, 'Ana', { type: 'start' }, rnd)
    const dart = (): Dart => ({ number: 1 + Math.floor(rnd() * 20), multiplier: (1 + Math.floor(rnd() * 3)) as 1 | 2 | 3 })
    for (let step = 0; step < 600 && g.phase !== 'over'; step++) {
      if (g.phase === 'throwing') g = act(g, g.throwerSeatId!, { type: 'submit', darts: [dart(), dart(), dart()] }, rnd)
      else {
        const owner = g.sides.find((s) => s.id === g.pending!.hits.find((h) => !h.confirmed)!.ownerId)!
        g = act(g, owner.seatIds[0]!, { type: 'confirm' }, rnd)
      }
      // The state itself must survive being stored as JSON.
      g = JSON.parse(JSON.stringify(g))
      if ((g.phase as string) === 'over') break
      for (const viewer of [...g.seats.map((s) => s.id), null]) {
        const view = viewFor(g, viewer)
        const mine = g.sides.find((s) => viewer && s.seatIds.includes(viewer))
        const throwing = mine && mine === g.sides[g.turnSide]
        // Numbers their owners closed themselves are announced to all players.
        const announced = g.events.filter((e) => e.kind === 'own').map((e) => e.number!)
        // A spectator only gets what both sides of a two-sided game know anyway.
        const shared = g.sides.length === 2 ? g.sides.flatMap((s) => s.taken) : []
        const known = new Set(
          mine ? [...mine.numbers, ...mine.taken, ...mine.closed, ...announced] : [...shared, ...announced],
        )
        for (const n of Object.keys(view.marks)) assert.ok(known.has(Number(n)))
        for (const s of view.sides) {
          assert.equal(s.reveal, null)
          assert.equal(s.card === null, viewer !== null)
          for (const n of s.card?.lost ?? []) assert.ok(known.has(n))
        }
        for (const e of view.events) assert.ok(e.number === null || known.has(e.number))
        if (!throwing) {
          assert.equal(view.pending?.darts ?? null, null)
          for (const h of view.pending?.hits ?? []) assert.ok(mine!.numbers.includes(h.number))
        }
      }
    }
    assert.equal(g.phase, 'over', `seed ${seed} finished`)
    assert.equal(g.sides.filter((s) => left(s) > 0).length, 1)
  }
})

test('a spectator sees hits and misses, but only numbers that every player knows', () => {
  let g = solo()
  g = throws(g, T(4), T(20), T(1)) // Knocks out Ben's 4, closes an empty 20 and loses Ana's own 1.
  g = run(g, seat(g, 1), { type: 'confirm' })
  const view = viewFor(g, null)
  assert.deepEqual(view.marks, {})
  assert.deepEqual(view.sides.map((s) => s.card), [
    { hits: 1, misses: 1, lost: [1] },
    { hits: 0, misses: 0, lost: [4] },
  ])
  assert.deepEqual(view.events.filter((e) => e.number).map((e) => [e.kind, e.number]), [['knockout', 4], ['own', 1]])

  let three = solo(3)
  three = throws(three, T(4), MISS, MISS)
  three = run(three, seat(three, 1), { type: 'confirm' })
  assert.deepEqual(viewFor(three, null).sides[1]!.card, { hits: 0, misses: 0, lost: [] }, 'the third player is not told')
})
