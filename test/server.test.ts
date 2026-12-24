/** Plays through the real HTTP API. Needs a database: see README. */
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { createApp } from '../server/app.ts'
import type { Snapshot } from '../shared/api.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL is not set'

let db: pg.Pool
let base = ''
let stop = () => {}

before(() => {
  if (!url) return
  db = new pg.Pool({ connectionString: url })
  const { app, closeStreams } = createApp(db, '/nonexistent')
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  stop = () => {
    closeStreams()
    server.close()
    server.closeAllConnections()
  }
})
after(async () => {
  stop()
  await db?.end()
})

/** One browser, with its own cookie. */
function browser() {
  let cookie = ''
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.getSetCookie().at(-1)
    if (set) cookie = set.split(';')[0]!
    return { status: res.status, body: await res.json() }
  }
  const see = async (code: string) => (await call('GET', `/api/games/${code}`)).body as Snapshot
  return {
    call,
    see,
    act: async (code: string, action: object, version?: number) =>
      call('POST', `/api/games/${code}/act`, { version: version ?? (await see(code)).version, action }),
    cookie: () => cookie,
    /** Opens the live stream and returns a function that closes it. */
    watch: async (code: string, query = '') => {
      const stopper = new AbortController()
      const res = await fetch(`${base}/api/games/${code}/stream${query}`, { headers: { cookie }, signal: stopper.signal })
      const reader = res.body!.getReader()
      const first = new TextDecoder().decode((await reader.read()).value)
      return { first, close: () => stopper.abort() }
    },
  }
}

let n = 0
async function member(name: string) {
  const b = browser()
  const email = `${name}-${Date.now()}-${n++}@example.com`
  const r = await b.call('POST', '/api/register', { name, email, password: 'treble-twenty' })
  assert.equal(r.status, 200)
  return { ...b, email }
}

test('guests can join but not start a game', { skip }, async () => {
  const guest = browser()
  assert.equal((await guest.call('POST', '/api/games')).status, 401)

  const ana = await member('Ana')
  const { code } = (await ana.call('POST', '/api/games')).body
  assert.equal((await guest.call('POST', `/api/games/${code}/join`, { name: 'Ben' })).status, 200)
  assert.equal((await guest.act(code, { type: 'start' })).status, 400)
  assert.equal((await ana.act(code, { type: 'start' })).status, 200)

  const late = browser()
  const refused = await late.call('POST', `/api/games/${code}/join`, { name: 'Cas' })
  assert.match(refused.body.error, /already started/)
})

test('wrong passwords and repeat emails are refused, and sign-in restores a seat', { skip }, async () => {
  const ana = await member('Ana')
  const { code } = (await ana.call('POST', '/api/games')).body
  const phone = browser()
  assert.equal((await phone.call('POST', '/api/login', { email: ana.email, password: 'wrong-one' })).status, 400)
  assert.equal(
    (await phone.call('POST', '/api/register', { name: 'X', email: ana.email, password: 'whatever1' })).status,
    400,
  )
  await phone.call('POST', '/api/login', { email: ana.email.toUpperCase(), password: 'treble-twenty' })
  assert.deepEqual((await phone.call('GET', '/api/me')).body.games, [code])
  assert.equal((await phone.see(code)).game.mySeatId, (await ana.see(code)).game.mySeatId)
})

test('a whole game over HTTP: hit, confirm, stale taps and a winner', { skip }, async () => {
  const ana = await member('Ana')
  const ben = browser()
  const { code } = (await ana.call('POST', '/api/games')).body
  await ben.call('POST', `/api/games/${code}/join`, { name: 'Ben' })
  await ana.act(code, { type: 'start' })

  const start = await ana.see(code)
  const anaFirst = start.game.throwerSeatId === start.game.mySeatId
  const [first, second] = anaFirst ? [ana, ben] : [ben, ana]
  const targets = Object.keys((await second.see(code)).game.marks).map(Number)
  assert.equal(targets.length, 3)

  const darts = targets.map((number) => ({ number, multiplier: 3 }))
  assert.equal((await second.act(code, { type: 'submit', darts })).status, 400, 'not their turn')
  const { version } = await first.see(code)
  // The same tap sent twice at once counts once.
  const both = await Promise.all([1, 2].map(() => first.act(code, { type: 'submit', darts }, version)))
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400])

  assert.equal((await second.see(code)).game.pending!.hits.length, 3)
  await second.act(code, { type: 'confirm' })
  const end = await second.see(code)
  assert.equal(end.game.phase, 'over')
  assert.equal(end.game.sides.find((s) => s.id === end.game.winnerId)!.name, anaFirst ? 'Ana' : 'Ben')
  assert.ok(end.game.sides.every((s) => s.reveal?.numbers.length === 3))
})

test('the live stream shows who is online, and only an absent host can be replaced', { skip }, async () => {
  const ana = await member('Ana')
  const ben = browser()
  const { code } = (await ana.call('POST', '/api/games')).body
  await ben.call('POST', `/api/games/${code}/join`, { name: 'Ben' })
  await ana.act(code, { type: 'start' })

  const stream = await ana.watch(code)
  assert.match(stream.first, /^data: \{"version"/)
  assert.equal((await ben.see(code)).online.length, 1)
  assert.equal((await ben.act(code, { type: 'claim_host' })).status, 400)
  stream.close()
  for (let i = 0; i < 50 && (await ben.see(code)).online.length; i++) await new Promise((r) => setTimeout(r, 20))
  assert.equal((await ben.act(code, { type: 'claim_host' })).status, 200)
  assert.equal((await ben.act(code, { type: 'host_skip' })).status, 200)
})

test('unknown games and malformed actions fail cleanly', { skip }, async () => {
  const ana = await member('Ana')
  assert.equal((await ana.call('GET', '/api/games/ZZZZZ')).status, 404)
  const { code } = (await ana.call('POST', '/api/games')).body
  const { version } = await ana.see(code)
  for (const body of [{}, { version }, { version, action: { type: 'nope' } }, { version, action: 7 }]) {
    assert.equal((await ana.call('POST', `/api/games/${code}/act`, body)).status, 400)
  }
  const { rows } = await db.query('select version from battle_darts.games where code = $1', [code])
  assert.equal(rows[0].version, version)
})

test('Killer over HTTP: pick it, add a player by name, mark and score', { skip }, async () => {
  const ana = await member('Ana')
  assert.equal((await ana.call('POST', '/api/games', { game: 'chess' })).status, 400)
  const { code } = (await ana.call('POST', '/api/games', { game: 'killer' })).body
  assert.equal((await ana.act(code, { type: 'add_player', name: 'Ben' })).status, 200)
  assert.equal((await ana.act(code, { type: 'start' })).status, 200)
  const round = { marks: { 20: 3 }, score: 60, started: false }
  assert.equal((await ana.act(code, { type: 'round', round })).status, 200)
  const { game } = await ana.see(code)
  assert.equal(game.killer!.cards.find((c) => c.total === 60)?.marks[20], 3)
})

test('games saved before Killer existed still load and play', { skip }, async () => {
  const ana = await member('Ana')
  const { code } = (await ana.call('POST', '/api/games')).body
  await browser().call('POST', `/api/games/${code}/join`, { name: 'Ben' })
  await db.query(
    `update battle_darts.games set state = state - 'game' - 'level' - 'rounds' - 'draft' where code = $1`, [code])
  assert.equal((await ana.act(code, { type: 'start' })).status, 200)
  assert.equal(Object.keys((await ana.see(code)).game.marks).length, 3)
})

test('Kricket over HTTP: bat, then bowl', { skip }, async () => {
  const ana = await member('Ana')
  const { code } = (await ana.call('POST', '/api/games', { game: 'kricket' })).body
  await ana.act(code, { type: 'add_player', name: 'Ben' })
  assert.equal((await ana.act(code, { type: 'start' })).status, 200)
  assert.equal((await ana.act(code, { type: 'bowl', hits: [1] })).status, 400)
  assert.equal((await ana.act(code, { type: 'bat', runs: 60 })).status, 200)
  assert.equal((await ana.act(code, { type: 'bowl', hits: [1, 3] })).status, 200)
  const { innings } = (await ana.see(code)).game.kricket!.match
  assert.deepEqual([innings[0].runs, innings[0].wickets], [60, 4])
})

test("7's over HTTP: both sides go for 1", { skip }, async () => {
  const ana = await member('Ana')
  const { code } = (await ana.call('POST', '/api/games', { game: 'sevens' })).body
  await ana.act(code, { type: 'add_player', name: 'Ben' })
  assert.equal((await ana.act(code, { type: 'start' })).status, 200)
  assert.equal((await ana.act(code, { type: 'hits', hits: [4] })).status, 400)
  assert.equal((await ana.act(code, { type: 'hits', hits: [1, 3] })).status, 200)
  assert.equal((await ana.act(code, { type: 'hits', hits: [] })).status, 200)
  const { cards, number } = (await ana.see(code)).game.sevens!
  assert.deepEqual([cards.map((c) => c.total), number], [[4, 0], 2])
})

test('the spectator link hides even your own numbers and never shows you as online', { skip }, async () => {
  const ana = await member('Ana')
  const ben = browser()
  const { code } = (await ana.call('POST', '/api/games')).body
  await ben.call('POST', `/api/games/${code}/join`, { name: 'Ben' })
  await ana.act(code, { type: 'start' })

  const seen = (await ana.call('GET', `/api/games/${code}?watch`)).body as Snapshot
  const stream = await ana.watch(code, '?watch')
  for (const { game, online } of [seen, JSON.parse(stream.first.slice('data: '.length)) as Snapshot]) {
    assert.equal(game.mySeatId, null)
    assert.deepEqual(game.marks, {})
    assert.ok(game.sides.every((s) => s.reveal === null && Object.keys(s.board!).length === 0))
    assert.deepEqual(online, [])
  }
  assert.deepEqual((await ben.see(code)).online, [])
  stream.close()
  assert.equal((await browser().act(code, { type: 'host_skip' })).status, 400)
})
