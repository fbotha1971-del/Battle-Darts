import { createHash, timingSafeEqual } from 'node:crypto'

export type Payfast = {
  /** Where people pay, and where notifications are checked. */
  origin: string
  sandbox: boolean
  merchantId: string
  merchantKey: string
  passphrase: string
  /** Members who registered before this moment play everything free. */
  chargeFrom: Date
}

/** Null when no merchant is set, and then nobody is charged. Half a setup stops the server from starting. */
export function payfastFromEnv(env: NodeJS.ProcessEnv): Payfast | null {
  const { PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_KEY, PAYFAST_PASSPHRASE, CHARGE_FROM, PAYFAST_SANDBOX } = env
  if (!PAYFAST_MERCHANT_ID) return null
  if (!PAYFAST_MERCHANT_KEY || !PAYFAST_PASSPHRASE) {
    throw new Error('PAYFAST_MERCHANT_KEY and PAYFAST_PASSPHRASE must be set too')
  }
  const chargeFrom = new Date(CHARGE_FROM ?? '')
  if (Number.isNaN(chargeFrom.getTime())) throw new Error('CHARGE_FROM must be a date, such as 2027-01-15T00:00:00Z')
  const sandbox = PAYFAST_SANDBOX === 'true'
  return {
    origin: sandbox ? 'https://sandbox.payfast.co.za' : 'https://www.payfast.co.za',
    sandbox,
    merchantId: PAYFAST_MERCHANT_ID,
    merchantKey: PAYFAST_MERCHANT_KEY,
    passphrase: PAYFAST_PASSPHRASE,
    chargeFrom,
  }
}

/** Encodes like PHP's urlencode, which Payfast signs with. */
const encode = (value: string) =>
  encodeURIComponent(value)
    .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+')

export function sign(fields: [string, string][], passphrase: string): string {
  const text = [...fields, ['passphrase', passphrase]].map(([k, v]) => `${k}=${encode(v!)}`).join('&')
  return createHash('md5').update(text).digest('hex')
}

/** The form that sends someone to Payfast. Payfast signs the fields in this order. */
export function checkoutForm(payfast: Payfast, payment: {
  id: string
  cents: number
  name: string
  returnUrl: string
  cancelUrl: string
  notifyUrl: string
}) {
  const fields: [string, string][] = [
    ['merchant_id', payfast.merchantId],
    ['merchant_key', payfast.merchantKey],
    ['return_url', payment.returnUrl],
    ['cancel_url', payment.cancelUrl],
    ['notify_url', payment.notifyUrl],
    ['m_payment_id', payment.id],
    ['amount', (payment.cents / 100).toFixed(2)],
    ['item_name', payment.name],
  ]
  return { url: `${payfast.origin}/eng/process`, fields: [...fields, ['signature', sign(fields, payfast.passphrase)]] }
}

/**
 * Reads a payment notification, or returns null if it isn't signed by Payfast for this merchant.
 * Only fields before the signature are signed, so the rest is dropped.
 */
export function readNotification(payfast: Payfast, body: string): Map<string, string> | null {
  const all = [...new URLSearchParams(body)]
  const end = all.findIndex(([k]) => k === 'signature')
  if (end < 0) return null
  const signed = all.slice(0, end)
  const theirs = Buffer.from(all[end]![1])
  const ours = Buffer.from(sign(signed, payfast.passphrase))
  if (theirs.length !== ours.length || !timingSafeEqual(theirs, ours)) return null
  const fields = new Map(signed)
  return fields.get('merchant_id') === payfast.merchantId ? fields : null
}

/**
 * Asks Payfast whether it really sent this notification. This takes the place of a list of
 * Payfast's addresses, which would break payments whenever they add one.
 */
export async function confirmWithPayfast(payfast: Payfast, body: string): Promise<boolean> {
  const res = await fetch(`${payfast.origin}/eng/query/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`Payfast answered ${res.status}`)
  return (await res.text()).trim().startsWith('VALID')
}
