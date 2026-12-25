import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { createApp } from '../server/app.ts'
import { payfastFromEnv, sign, type Payfast } from '../server/payfast.ts'
import type { Checkout, Me } from '../shared/api.ts'
import { GAMES } from '../shared/game.ts'
import { priceOf, type Access } from '../shared/pricing.ts'

test('prices: R20 for the first game, R10 for the next, R50 for all six', () => {
  const access = (games: Access['games']): Access => ({ unlimited: false, freeLeft: 0, games })
  assert.equal(priceOf(access([]), 'killer'), 2000)
  assert.equal(priceOf(access([]), 'all'), 5000)
  assert.equal(priceOf(access(['killer']), '501'), 1000)
  assert.equal(priceOf(access(['killer']), 'killer'), null)
  assert.equal(priceOf(access(['killer']), 'all'), null, 'the other five cost R50 one by one anyway')
  assert.equal(priceOf({ ...access([]), unlimited: true }, 'all'), null)
})

test('nobody is charged without settings, and half a setup is refused', () => {
  assert.equal(payfastFromEnv({}), null)
  const env = { PAYFAST_MERCHANT_ID: '1', PAYFAST_MERCHANT_KEY: 'k', PAYFAST_PASSPHRASE: 'p' }
  assert.throws(() => payfastFromEnv({ PAYFAST_MERCHANT_ID: '1' }))
  assert.throws(() => payfastFromEnv(env), /CHARGE_FROM/)
  const live = payfastFromEnv({ ...env, CHARGE_FROM: '2027-01-15T00:00:00Z' })!
  assert.deepEqual([live.sandbox, live.origin], [false, 'https://www.payfast.co.za'])
})

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL is not set'

let db: pg.Pool
let base = ''
let payfast: Payfast
/** What the stand-in for Payfast answers when asked if it sent a notification. */
let answer = 'VALID'
const servers: Server[] = []
let closeStreams = () => {}

before(async () => {
  if (!url) return
  db = new pg.Pool({ connectionString: url })
  const listen = async (server: Server) => {
    servers.push(server)
    if (!server.listening) await new Promise((done) => server.once('listening', done))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }
  const origin = await listen(createServer((req, res) => req.resume().on('end', () => res.end(answer))).listen(0))
  payfast = { origin, sandbox: true, merchantId: '10000100', merchantKey: 'key', passphrase: 'a pass/phrase', chargeFrom: new Date(0) }
  const made = createApp(db, '/nonexistent', payfast)
  closeStreams = made.closeStreams
  base = await listen(made.app.listen(0))
})
after(async () => {
  closeStreams()
  for (const s of servers) (s.close(), s.closeAllConnections())
  await db?.end()
})

let n = 0
async function member() {
  let cookie = ''
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    cookie = res.headers.getSetCookie().at(-1)?.split(';')[0] ?? cookie
    return { status: res.status, body: await res.json() }
  }
  const email = `pay-${Date.now()}-${n++}@example.com`
  await call('POST', '/api/register', { name: 'Ana', email, password: 'treble-twenty' })
  const access = async () => ((await call('GET', '/api/me')).body as Me).access!
  /** Sets up a game against a typed-in player and returns a function that starts it. */
  const setUp = async (game: string) => {
    const { code } = (await call('POST', '/api/games', { game })).body
    const act = async (action: object) => {
      const { version } = (await call('GET', `/api/games/${code}`)).body
      return call('POST', `/api/games/${code}/act`, { version, action })
    }
    await act({ type: 'add_player', name: 'Ben' })
    return () => act({ type: 'start' })
  }
  const play = async (game: string) => (await setUp(game))()
  const checkout = (item: string, code?: string) => call('POST', '/api/payments', { item, code })
  return { call, email, access, setUp, play, checkout }
}

/** The notification Payfast would send for a checkout. */
function notification(form: Checkout, changes: Record<string, string> = {}, passphrase = payfast.passphrase) {
  const sent = Object.fromEntries(form.fields) as Record<string, string>
  const fields = Object.entries({
    m_payment_id: sent.m_payment_id!,
    pf_payment_id: '1089250',
    payment_status: 'COMPLETE',
    item_name: sent.item_name!,
    item_description: '',
    amount_gross: sent.amount!,
    merchant_id: sent.merchant_id!,
    ...changes,
  })
  return new URLSearchParams([...fields, ['signature', sign(fields, passphrase)]]).toString()
}
const notify = async (body: string) =>
  (await fetch(`${base}/api/payfast/notify`, {
    method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' },
  })).status

test('three free starts of any game, then it has to be unlocked', { skip }, async () => {
  const ana = await member()
  assert.deepEqual(await ana.access(), { unlimited: false, freeLeft: 3, games: [] })
  assert.equal((await ana.play('301')).status, 200)
  assert.equal((await ana.play('killer')).status, 200)
  // Two phones at once can't share the last free game.
  const starts = [await ana.setUp('301'), await ana.setUp('501')]
  const both = await Promise.all(starts.map((start) => start()))
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400])
  assert.match(both.find((r) => r.status === 400)!.body.error, /free games. Unlock/)
  assert.equal((await ana.access()).freeLeft, 0)
})

test('paying unlocks the game once Payfast confirms it', { skip }, async () => {
  const ana = await member()
  for (let i = 0; i < 3; i++) await ana.play('301')
  assert.equal((await ana.checkout('darts')).status, 400)
  const form = (await ana.checkout('killer', 'BCDFG')).body as Checkout
  const sent = Object.fromEntries(form.fields)
  assert.deepEqual([sent.amount, sent.item_name, sent.cancel_url], ['20.00', 'Battle Darts: Killer', `${base}/g/BCDFG`])

  assert.equal(await notify(notification(form, { payment_status: 'CANCELLED' })), 200)
  assert.equal((await ana.play('killer')).status, 400)
  const status = `/api/payments/${sent.m_payment_id}`
  assert.deepEqual((await ana.call('GET', status)).body, { item: 'killer', paid: false })

  assert.equal(await notify(notification(form)), 200)
  assert.equal(await notify(notification(form)), 200, 'Payfast may say it twice')
  assert.deepEqual((await ana.call('GET', status)).body, { item: 'killer', paid: true })
  assert.equal((await (await member()).call('GET', status)).status, 400, "someone else's payment")
  assert.deepEqual((await ana.access()).games, ['killer'])
  assert.equal((await ana.play('killer')).status, 200)
  assert.equal((await ana.play('301')).status, 400)

  assert.equal(Object.fromEntries((await ana.checkout('301')).body.fields).amount, '10.00')
  assert.equal((await ana.checkout('killer')).status, 400, 'already theirs')

  await db.query("update battle_darts.payments set status = 'refunded' where id = $1", [sent.m_payment_id])
  assert.equal((await ana.play('killer')).status, 400)
})

test('R50 unlocks everything', { skip }, async () => {
  const ana = await member()
  const form = (await ana.checkout('all')).body as Checkout
  assert.equal(Object.fromEntries(form.fields).amount, '50.00')
  await notify(notification(form))
  // Battle Darts needs a second phone, so it can't start here.
  for (const game of GAMES.filter((g) => g !== 'battle')) assert.equal((await ana.play(game)).status, 200, game)
  assert.equal((await ana.access()).unlimited, true)
  assert.equal((await db.query('select from battle_darts.free_games f join battle_darts.users u on u.id = f.user_id where u.email = $1', [ana.email])).rowCount, 0)
})

test('forged notifications unlock nothing', { skip }, async () => {
  const ana = await member()
  const form = (await ana.checkout('all')).body as Checkout
  assert.equal(await notify(notification(form, {}, 'guessed')), 400)
  assert.equal(await notify(notification(form, { amount_gross: '5.00' })), 400)
  assert.equal(await notify(notification(form, { merchant_id: '1' })), 400)
  assert.equal(await notify(notification(form, { m_payment_id: 'nonsense' })), 400)
  assert.equal(await notify(`${notification(form, { payment_status: 'FAILED' })}&payment_status=COMPLETE`), 200)
  assert.equal(await notify(''), 400)
  answer = 'INVALID'
  assert.equal(await notify(notification(form)), 400)
  answer = 'VALID'
  assert.equal((await ana.access()).unlimited, false)
})

test('members from before charging began play free, and test money never counts on the live site', { skip }, async () => {
  const ana = await member()
  await notify(notification((await ana.checkout('all')).body))
  assert.equal((await ana.access()).unlimited, true)
  payfast.sandbox = false
  assert.equal((await ana.access()).unlimited, false)
  payfast.chargeFrom = new Date(Date.now() + 60_000)
  assert.equal((await ana.access()).unlimited, true)
  payfast.chargeFrom = new Date(0)
  payfast.sandbox = true
})

test('averages and friends stats need a paid game, wins do not', { skip }, async () => {
  const [ana, ben] = [await member(), await member()]
  await ana.call('POST', '/api/friends', { email: ben.email })
  await ben.call('POST', '/api/friends', { email: ana.email })
  const { code } = (await ana.call('POST', '/api/games', { game: '301' })).body
  const act = async (action: object) => {
    const { version } = (await ana.call('GET', `/api/games/${code}`)).body
    return ana.call('POST', `/api/games/${code}/act`, { version, action })
  }
  await act({ type: 'add_player', name: 'Cas' })
  await act({ type: 'start' })
  for (const visit of [{ score: 180 }, { score: 100 }, { score: 121, double: true }]) await act({ type: 'visit', ...visit })

  const before = (await ana.call('GET', '/api/stats')).body
  assert.deepEqual([before.locked, before.games[0].played, before.games[0].average], [true, 1, null])
  const friend = `/api/friends/${before.friends[0].id}/stats`
  assert.equal((await ana.call('GET', friend)).status, 400)

  await notify(notification((await ana.checkout('kricket')).body))
  const after = (await ana.call('GET', '/api/stats')).body
  assert.equal(after.locked, false)
  assert.ok(after.games[0].average > 0)
  assert.equal((await ana.call('GET', friend)).status, 200)
})
