import { randomInt, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import type { Pool } from 'pg'
import { act, createGame, joinGame, RuleError, upgrade, viewFor, type Action, type GameState } from '../shared/game.ts'
import type { Snapshot } from '../shared/api.ts'
import { seesAllStats } from '../shared/pricing.ts'
import { ensureSession, getSession, limit, login, logout, register, type Session } from './auth.ts'
import type { Payfast } from './payfast.ts'
import { accessOf, onNotification, payForStart, paymentStatus, startPayment } from './payments.ts'
import { acceptFriend, askFriend, countRequests, friendStats, removeFriend, statsFor, trackResult } from './stats.ts'

const secureRandom = () => randomInt(2 ** 32) / 2 ** 32
// No vowels, and nothing that looks like another character.
const CODE_LETTERS = 'BCDFGHJKMNPQRSTVWXZ'
const newCode = () => Array.from({ length: 5 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')

class NotFound extends Error {}
class SignedOut extends Error {}

type Member = { seat_id: string; session_id: string | null; user_id: string | null }
type Row = { state: GameState; version: number }
const upgraded = (row: Row): Row => ({ ...row, state: upgrade(row.state) })
type Listener = { session: Session | null; res: Response }

export function createApp(db: Pool, clientDir: string, payfast: Payfast | null = null) {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')
  // The pay form may go to Payfast, which passes people on between its own sites.
  const payTo = payfast ? ` ${payfast.origin} https://*.payfast.co.za https://*.payfast.io` : ''
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        `default-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${payTo}`,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    })
    next()
  })
  app.use('/api', express.json({ limit: '10kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  // Phones currently watching each game. This lives in memory, so the app must
  // run as a single replica.
  const listeners = new Map<string, Set<Listener>>()

  async function load(code: string): Promise<{ row: Row; members: Member[] }> {
    const [games, members] = await Promise.all([
      db.query('select state, version from battle_darts.games where code = $1', [code]),
      db.query('select seat_id, session_id, user_id from battle_darts.members where game_code = $1', [code]),
    ])
    if (!games.rows[0]) throw new NotFound()
    return { row: upgraded(games.rows[0]), members: members.rows }
  }

  function seatOf(members: Member[], state: GameState, session: Session | null): string | null {
    if (!session) return null
    const seated = members.filter((m) => state.seats.some((s) => s.id === m.seat_id && !s.gone))
    const seat =
      seated.find((m) => m.session_id === session.id) ??
      seated.find((m) => session.user !== null && m.user_id === session.user.id)
    return seat?.seat_id ?? null
  }

  function onlineSeats(code: string, state: GameState, members: Member[]): string[] {
    const ids = [...(listeners.get(code) ?? [])].map((l) => seatOf(members, state, l.session))
    return [...new Set(ids)].filter((id) => id !== null)
  }

  function snapshot(code: string, row: Row, members: Member[], session: Session | null): Snapshot {
    return {
      version: row.version,
      game: viewFor(row.state, seatOf(members, row.state, session)),
      online: onlineSeats(code, row.state, members),
    }
  }

  const send = (res: Response, data: Snapshot) => res.write(`data: ${JSON.stringify(data)}\n\n`)

  async function broadcast(code: string) {
    const watching = listeners.get(code)
    if (!watching?.size) return
    const { row, members } = await load(code)
    for (const l of watching) send(l.res, snapshot(code, row, members, l.session))
  }
  const broadcastSoon = (code: string) =>
    broadcast(code).catch((err) => console.error('broadcast failed', code, err))

  /** Runs one change to a game with the row locked, so moves can't collide. */
  async function change(
    code: string,
    fn: (row: Row, members: Member[], tx: { query: Pool['query'] }) => Promise<GameState>,
  ) {
    const tx = await db.connect()
    try {
      await tx.query('begin')
      const games = await tx.query('select state, version from battle_darts.games where code = $1 for update', [code])
      if (!games.rows[0]) throw new NotFound()
      const members = await tx.query(
        'select seat_id, session_id, user_id from battle_darts.members where game_code = $1',
        [code],
      )
      const row = upgraded(games.rows[0])
      const next = await fn(row, members.rows, tx as unknown as { query: Pool['query'] })
      await tx.query(
        'update battle_darts.games set state = $2, version = version + 1, updated_at = now() where code = $1',
        [code, JSON.stringify(next)],
      )
      await trackResult(tx as unknown as { query: Pool['query'] }, row.state, next)
      await tx.query('commit')
    } catch (err) {
      await tx.query('rollback').catch(() => {})
      throw err
    } finally {
      tx.release()
    }
    void broadcastSoon(code)
  }

  const codeOf = (req: Request) => String(req.params.code).toUpperCase()
  /** On the spectator link even a player is a stranger, so their own numbers stay off that screen. */
  const viewer = async (req: Request) => (req.query.watch === undefined ? getSession(db, req) : null)

  app.get('/healthz', async (_req, res) => {
    await db.query('select 1 from battle_darts.games limit 1')
    res.send('ok')
  })

  app.get('/api/me', async (req, res) => {
    const session = await getSession(db, req)
    if (!session) return void res.json({ user: null, games: [], requests: 0, access: null })
    const { rows } = await db.query(
      `select g.code
         from battle_darts.members m join battle_darts.games g on g.code = m.game_code
        where (m.session_id = $1 or m.user_id = $2)
          and g.state->>'phase' <> 'over'
          and g.updated_at > now() - interval '12 hours'
          and exists (select from jsonb_array_elements(g.state->'seats') s
                       where s->>'id' = m.seat_id and not (s->>'gone')::boolean)
        order by g.updated_at desc limit 1`,
      [session.id, session.user?.id ?? null],
    )
    const [requests, access] = session.user
      ? await Promise.all([countRequests(db, session.user.id), accessOf(db, payfast, session.user.id)])
      : [0, null]
    res.json({ user: session.user, games: rows.map((r) => r.code), requests, access })
  })

  const minutes = 60_000
  const perIp = (req: Request) => req.ip ?? ''
  const perLogin = (req: Request) => `${req.ip} ${String(req.body?.email).toLowerCase()}`
  app.post('/api/register', limit(20, 60 * minutes, perIp), (req, res) => register(db, req, res))
  app.post('/api/login', limit(60, 15 * minutes, perIp), limit(10, 15 * minutes, perLogin), (req, res) =>
    login(db, req, res),
  )
  app.post('/api/logout', (req, res) => logout(db, req, res))

  const memberId = async (req: Request) => {
    const session = await getSession(db, req)
    if (!session?.user) throw new SignedOut()
    return session.user.id
  }
  app.get('/api/stats', async (req, res) => {
    const id = await memberId(req)
    res.json(await statsFor(db, id, seesAllStats(await accessOf(db, payfast, id))))
  })
  app.get('/api/friends/:id/stats', async (req, res) => {
    const id = await memberId(req)
    if (!seesAllStats(await accessOf(db, payfast, id))) {
      throw new RuleError("Friends' stats are for members who have unlocked a game.")
    }
    res.json(await friendStats(db, id, req.params.id))
  })
  app.post('/api/friends', limit(30, 60 * minutes, perIp), async (req, res) => {
    await askFriend(db, await memberId(req), req.body)
    res.json({ ok: true })
  })
  app.post('/api/friends/:id/accept', async (req, res) => {
    const accepted = await acceptFriend(db, await memberId(req), req.params.id)
    if (!accepted) throw new RuleError('That request is no longer there.')
    res.json({ ok: true })
  })
  app.post('/api/friends/:id/remove', async (req, res) => {
    await removeFriend(db, await memberId(req), req.params.id)
    res.json({ ok: true })
  })

  app.post('/api/payments', limit(30, 60 * minutes, perIp), async (req, res) => {
    res.status(201).json(await startPayment(db, payfast, await memberId(req), req))
  })
  app.get('/api/payments/:id', async (req, res) => {
    res.json(await paymentStatus(db, await memberId(req), req.params.id))
  })
  app.post('/api/payfast/notify', express.text({ type: 'application/x-www-form-urlencoded', limit: '20kb' }), (req, res) =>
    onNotification(db, payfast, req, res),
  )

  app.post('/api/games', limit(30, 60 * minutes, perIp), async (req, res) => {
    const session = await getSession(db, req)
    if (!session?.user) return void res.status(401).json({ error: 'Sign in to start a game.' })
    const seatId = randomUUID()
    for (;;) {
      const code = newCode()
      const state = createGame(code, { id: seatId, name: session.user.name }, req.body?.game)
      const { rowCount } = await db.query(
        `insert into battle_darts.games (code, state, created_by) values ($1, $2, $3)
         on conflict (code) do nothing`,
        [code, JSON.stringify(state), session.user.id],
      )
      if (!rowCount) continue
      await db.query(
        'insert into battle_darts.members (game_code, seat_id, session_id, user_id) values ($1, $2, $3, $4)',
        [code, seatId, session.id, session.user.id],
      )
      return void res.status(201).json({ code })
    }
  })

  app.get('/api/games/:code', async (req, res) => {
    const code = codeOf(req)
    const [session, { row, members }] = await Promise.all([viewer(req), load(code)])
    res.json(snapshot(code, row, members, session))
  })

  app.get('/api/games/:code/stream', async (req, res) => {
    const code = codeOf(req)
    const [session, { row, members }] = await Promise.all([viewer(req), load(code)])
    if (req.destroyed) return
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const me: Listener = { session, res }
    if (!listeners.has(code)) listeners.set(code, new Set())
    listeners.get(code)!.add(me)
    send(res, snapshot(code, row, members, session))
    // Only players show as online, so nobody needs to hear about a spectator.
    if (session) void broadcastSoon(code)
    const heartbeat = setInterval(() => res.write(': still here\n\n'), 20_000)
    res.on('close', () => {
      clearInterval(heartbeat)
      listeners.get(code)?.delete(me)
      if (listeners.get(code)?.size === 0) listeners.delete(code)
      if (session) void broadcastSoon(code)
    })
  })

  app.post('/api/games/:code/join', limit(60, 15 * minutes, perIp), async (req, res) => {
    const code = codeOf(req)
    await load(code) // Don't create a session for a game that isn't there.
    const session = await ensureSession(db, req, res)
    await change(code, async (row, members, tx) => {
      if (seatOf(members, row.state, session)) return row.state
      const seatId = randomUUID()
      const next = joinGame(row.state, { id: seatId, name: String(req.body?.name ?? '') })
      await tx.query(
        'insert into battle_darts.members (game_code, seat_id, session_id, user_id) values ($1, $2, $3, $4)',
        [code, seatId, session.id, session.user?.id ?? null],
      )
      return next
    })
    res.json({ ok: true })
  })

  app.post('/api/games/:code/act', async (req, res) => {
    const code = codeOf(req)
    const session = await getSession(db, req)
    const action = req.body?.action as Action
    await change(code, async (row, members, tx) => {
      const seatId = seatOf(members, row.state, session)
      if (!seatId) throw new RuleError('You are not in this game.')
      // A second tap, or a tap on an old screen, must not count twice.
      if (req.body?.version !== row.version) {
        throw new RuleError('The game has moved on. Have another look at the board.')
      }
      if ((action?.type === 'start' || action?.type === 'rematch') && !session!.user) {
        throw new RuleError('Only a registered member can start a game. Sign in first.')
      }
      if (action?.type === 'claim_host') {
        if (onlineSeats(code, row.state, members).includes(row.state.hostSeatId)) {
          throw new RuleError('The host is still here.')
        }
        if (row.state.phase === 'lobby' && !session!.user) {
          throw new RuleError('Only a registered member can start a game. Sign in first.')
        }
      }
      if (action?.type === 'start' && row.state.hostWentFirst === undefined) {
        const last = await tx.query(
          // A rematch that was set up but never started has no sides, and remembers it instead.
          `select coalesce((state->>'hostWentFirst')::boolean, state->'sides'->0->'seatIds' ? (state->>'hostSeatId')) as host_first
           from battle_darts.games
           where created_by = $1 and code <> $2 and (state ? 'hostWentFirst' or state->'sides'->0 is not null)
           order by updated_at desc limit 1`,
          [session!.user!.id, code],
        )
        if (last.rows[0]) row.state.hostWentFirst = last.rows[0].host_first
      }
      const next = act(row.state, seatId, action ?? ({} as Action), secureRandom)
      if (action?.type === 'start') await payForStart(tx, payfast, session!.user!.id, next.game)
      return next
    })
    res.json({ ok: true })
  })

  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }))

  if (existsSync(clientDir)) {
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '1y' }))
    app.use(express.static(clientDir, { index: false }))
    app.get(/.*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(path.join(clientDir, 'index.html'))
    })
  }

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err)
    if (err instanceof RuleError) return void res.status(400).json({ error: err.message })
    if (err instanceof SignedOut) return void res.status(401).json({ error: 'Sign in first.' })
    if (err instanceof NotFound) return void res.status(404).json({ error: 'There is no game with that code.' })
    if (err.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: 'Bad request.' })
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on our side. Try again.' })
  })

  return {
    app,
    /** Ends every open stream, so a deploy can shut down and phones reconnect. */
    closeStreams() {
      for (const set of listeners.values()) for (const l of set) l.res.end()
    },
  }
}
