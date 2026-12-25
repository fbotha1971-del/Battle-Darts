import type { Request, Response } from 'express'
import type { Pool } from 'pg'
import type { Checkout } from '../shared/api.ts'
import { GAME_NAME, GAMES, RuleError, type GameName } from '../shared/game.ts'
import { canStart, FREE_GAMES, isUnlocked, priceOf, UNLIMITED, type Access, type Item } from '../shared/pricing.ts'
import { checkoutForm, confirmWithPayfast, readNotification, type Payfast } from './payfast.ts'

type Db = { query: Pool['query'] }

const isId = (id: unknown) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(id))

/** Without Payfast settings nobody is charged, and the payment tables aren't touched. */
export async function accessOf(db: Db, payfast: Payfast | null, userId: string): Promise<Access> {
  if (!payfast) return UNLIMITED
  const { rows } = await db.query(
    `select u.created_at < $2 as early,
            (select count(*)::int from battle_darts.free_games where user_id = u.id) as used,
            array(select distinct item from battle_darts.payments
                   where user_id = u.id and status = 'paid' and sandbox = $3) as items
       from battle_darts.users u where u.id = $1`,
    [userId, payfast.chargeFrom, payfast.sandbox],
  )
  const { early, used, items } = rows[0]
  if (early || items.includes('all')) return UNLIMITED
  return {
    unlimited: false,
    freeLeft: Math.max(0, FREE_GAMES - used),
    games: GAMES.filter((g) => items.includes(g)),
  }
}

/** Refuses a game that isn't unlocked, or uses up a free one. Runs in the transaction that starts the game. */
export async function payForStart(tx: Db, payfast: Payfast | null, userId: string, game: GameName) {
  if (!payfast) return
  // One start at a time per member, so that two phones can't share the last free game.
  await tx.query('select from battle_darts.users where id = $1 for update', [userId])
  const access = await accessOf(tx, payfast, userId)
  if (!canStart(access, game)) {
    throw new RuleError(`You have played your ${FREE_GAMES} free games. Unlock ${GAME_NAME[game]} to start it.`)
  }
  if (isUnlocked(access, game)) return
  await tx.query('insert into battle_darts.free_games (user_id, game) values ($1, $2)', [userId, game])
}

export async function startPayment(db: Db, payfast: Payfast | null, userId: string, req: Request): Promise<Checkout> {
  const item = req.body?.item as Item
  if (item !== 'all' && !GAMES.includes(item)) throw new RuleError('Unknown game.')
  const cents = priceOf(await accessOf(db, payfast, userId), item)
  if (!payfast || cents === null) throw new RuleError('There is nothing to pay for that.')
  const { rows } = await db.query(
    'insert into battle_darts.payments (user_id, item, amount_cents, sandbox) values ($1, $2, $3, $4) returning id',
    [userId, item, cents, payfast.sandbox],
  )
  const id: string = rows[0].id
  const origin = `${req.protocol}://${req.get('host')}`
  const code = /^[A-Z]{5}$/.test(req.body?.code) ? `g/${req.body.code}` : ''
  return checkoutForm(payfast, {
    id,
    cents,
    name: `Battle Darts: ${item === 'all' ? 'all games' : GAME_NAME[item]}`,
    returnUrl: `${origin}/pay/${id}`,
    cancelUrl: `${origin}/${code}`,
    notifyUrl: `${origin}/api/payfast/notify`,
  })
}

export async function paymentStatus(db: Db, userId: string, id: unknown) {
  const { rows } = isId(id)
    ? await db.query('select item, status from battle_darts.payments where id = $1 and user_id = $2', [id, userId])
    : { rows: [] }
  if (!rows[0]) throw new RuleError('That payment is not on this account.')
  return { item: rows[0].item as Item, paid: rows[0].status === 'paid' }
}

/** Payfast calls this from its own servers. Anything but a 200 makes it try again later. */
export async function onNotification(db: Db, payfast: Payfast | null, req: Request, res: Response) {
  const refuse = (why: string) => {
    console.error('payment notification refused:', why)
    res.status(400).send('refused')
  }
  if (!payfast) return refuse('payments are off')
  const body = typeof req.body === 'string' ? req.body : ''
  const fields = readNotification(payfast, body)
  if (!fields) return refuse('bad signature or merchant')
  const id = fields.get('m_payment_id')
  const { rows } = isId(id)
    ? await db.query('select user_id, item, amount_cents, status from battle_darts.payments where id = $1 and sandbox = $2', [
        id, payfast.sandbox,
      ])
    : { rows: [] }
  const payment = rows[0]
  if (!payment) return refuse('unknown payment')
  if (Math.round(Number(fields.get('amount_gross')) * 100) !== payment.amount_cents) return refuse(`wrong amount for ${id}`)
  if (!(await confirmWithPayfast(payfast, body))) return refuse(`Payfast did not send ${id}`)

  if (fields.get('payment_status') === 'COMPLETE') {
    const { rowCount } = await db.query(
      `update battle_darts.payments set status = 'paid', paid_at = now(), payfast_id = $2
        where id = $1 and status = 'pending'`,
      [id, fields.get('pf_payment_id') ?? null],
    )
    if (rowCount) {
      const paid = await db.query(
        `select count(*)::int as n from battle_darts.payments
          where user_id = $1 and item = $2 and status = 'paid' and sandbox = $3`,
        [payment.user_id, payment.item, payfast.sandbox],
      )
      if (paid.rows[0].n > 1) console.error('paid twice for the same thing, refund one:', id)
    }
  }
  res.send('ok')
}
