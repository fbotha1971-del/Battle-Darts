import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import type { Pool } from 'pg'
import { cleanName, RuleError } from '../shared/game.ts'

export type Session = { id: string; user: { id: string; name: string } | null }

const COOKIE = 'bd_session'
const YEAR = 365 * 24 * 60 * 60 * 1000
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

const hashToken = (token: string) => createHash('sha256').update(token).digest()

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
  )
}

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`
}

async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'base64'))
  return timingSafeEqual(await derive(password, salt!), key!)
}

function readToken(req: Request): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === COOKIE && value) return value
  }
  return null
}

function setCookie(req: Request, res: Response, token: string) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: YEAR, path: '/' })
}

/** Finds this browser's session, or returns null if it has none yet. */
export async function getSession(db: Pool, req: Request): Promise<Session | null> {
  const token = readToken(req)
  if (!token) return null
  const { rows } = await db.query(
    `select s.id, u.id as user_id, u.name
       from battle_darts.sessions s left join battle_darts.users u on u.id = s.user_id
      where s.token_hash = $1`,
    [hashToken(token)],
  )
  const row = rows[0]
  if (!row) return null
  return { id: row.id, user: row.user_id ? { id: row.user_id, name: row.name } : null }
}

export async function ensureSession(db: Pool, req: Request, res: Response): Promise<Session> {
  const existing = await getSession(db, req)
  if (existing) return existing
  const token = randomBytes(32).toString('base64url')
  const { rows } = await db.query(
    'insert into battle_darts.sessions (token_hash) values ($1) returning id',
    [hashToken(token)],
  )
  setCookie(req, res, token)
  return { id: rows[0].id, user: null }
}

/** Signs the browser in under a fresh token, keeping any seats it already has. */
async function signIn(db: Pool, req: Request, res: Response, userId: string) {
  const session = await ensureSession(db, req, res)
  const token = randomBytes(32).toString('base64url')
  await db.query('update battle_darts.sessions set token_hash = $1, user_id = $2 where id = $3', [
    hashToken(token),
    userId,
    session.id,
  ])
  setCookie(req, res, token)
}

function credentials(body: any) {
  const email = String(body?.email ?? '').trim().toLowerCase()
  const password = String(body?.password ?? '')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new RuleError('Enter a valid email address.')
  }
  if (password.length > 200) throw new RuleError('That password is too long.')
  return { email, password }
}

export async function register(db: Pool, req: Request, res: Response) {
  const { email, password } = credentials(req.body)
  const name = cleanName(String(req.body?.name ?? ''))
  if (password.length < 8) throw new RuleError('Use at least 8 characters for the password.')
  const { rows } = await db.query(
    `insert into battle_darts.users (email, name, password_hash) values ($1, $2, $3)
     on conflict (email) do nothing returning id`,
    [email, name, await hashPassword(password)],
  )
  if (!rows[0]) throw new RuleError('That email already has an account. Sign in instead.')
  await signIn(db, req, res, rows[0].id)
  res.json({ user: { id: rows[0].id, name } })
}

// Checked when the email is unknown, so both failures take the same time.
const decoy = hashPassword(randomBytes(16).toString('hex'))

export async function login(db: Pool, req: Request, res: Response) {
  const { email, password } = credentials(req.body)
  const { rows } = await db.query('select id, name, password_hash from battle_darts.users where email = $1', [email])
  const user = rows[0]
  const ok = await checkPassword(password, user?.password_hash ?? (await decoy))
  if (!user || !ok) throw new RuleError('Email or password is wrong.')
  await signIn(db, req, res, user.id)
  res.json({ user: { id: user.id, name: user.name } })
}

export async function logout(db: Pool, req: Request, res: Response) {
  const session = await getSession(db, req)
  if (session) await db.query('update battle_darts.sessions set user_id = null where id = $1', [session.id])
  res.json({ user: null })
}

/** Caps attempts per key. Held in memory, which is enough for one server. */
export function limit(max: number, windowMs: number, key: (req: Request) => string) {
  const seen = new Map<string, { count: number; until: number }>()
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    if (seen.size > 10_000) for (const [k, v] of seen) if (v.until < now) seen.delete(k)
    const k = key(req)
    const entry = seen.get(k)
    if (!entry || entry.until < now) {
      seen.set(k, { count: 1, until: now + windowMs })
      return next()
    }
    if (++entry.count > max) {
      res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' })
      return
    }
    next()
  }
}
