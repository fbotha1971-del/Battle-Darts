import { useEffect, useState } from 'react'
import type { Checkout, Me } from '../../shared/api.ts'
import { GAME_NAME, GAMES, type GameName } from '../../shared/game.ts'
import { FREE_GAMES, isUnlocked, priceOf, rand, seesAllStats, type Access, type Item } from '../../shared/pricing.ts'
import { api, ApiError, messageOf } from './api.ts'
import { Notice, Sheet } from './ui.tsx'

const gamesLeft = (n: number) => (n === 1 ? '1 free game' : `${n} free games`)

/** What they have left and what the rest costs. Shows nothing to members who have it all. */
export function AccessNote({ access, unlock }: { access: Access; unlock: () => void }) {
  if (access.unlimited) return null
  const all = priceOf(access, 'all')
  const one = rand(priceOf(access, GAMES.find((g) => !isUnlocked(access, g))!)!)
  return (
    <>
      <p className="quiet">
        {access.freeLeft > 0
          ? `You have ${gamesLeft(access.freeLeft)} left to start. After that, `
          : `Your ${FREE_GAMES} free games are used up. `}
        {all !== null
          ? `${access.freeLeft > 0 ? 'all' : 'All'} six games cost ${rand(all)} once, or one game costs ${one}.`
          : `${access.freeLeft > 0 ? 'each' : 'Each'} extra game costs ${one} once.`}
      </p>
      <button onClick={unlock}>Unlock games</button>
    </>
  )
}

/** Offers one game, or every locked game when none is given, and sends them to Payfast. */
export function PaySheet({ access, game, code, onClose }: {
  access: Access
  game?: GameName | null
  /** The game to come back to. */
  code?: string
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const all = priceOf(access, 'all')
  const locked = (game ? [game] : GAMES).filter((g) => !isUnlocked(access, g))

  // Coming back from Payfast with the back button brings this page back as it was.
  useEffect(() => {
    const onShow = () => setBusy(false)
    addEventListener('pageshow', onShow)
    return () => removeEventListener('pageshow', onShow)
  }, [])

  const pay = async (item: Item) => {
    setBusy(true)
    setProblem(null)
    try {
      const { url, fields } = await api<Checkout>('POST', '/payments', { item, code })
      const form = document.createElement('form')
      form.method = 'post'
      form.action = url
      for (const [name, value] of fields) {
        const input = document.createElement('input')
        input.type = 'hidden'
        input.name = name!
        input.value = value!
        form.append(input)
      }
      document.body.append(form)
      form.submit()
      form.remove()
    } catch (err) {
      setProblem(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <Sheet title={game ? `Unlock ${GAME_NAME[game]}` : 'Unlock games'} onClose={onClose}>
      <p>You pay once and can start it as often as you like. Joining someone else's game is always free.</p>
      <Notice>{problem}</Notice>
      <div className="prices">
        {all !== null && (
          <button className="primary" disabled={busy} onClick={() => pay('all')}>
            <span>All six games</span>
            <strong>{rand(all)}</strong>
          </button>
        )}
        {locked.map((g) => (
          <button key={g} disabled={busy} onClick={() => pay(g)}>
            <span>{all !== null ? `Only ${GAME_NAME[g]}` : GAME_NAME[g]}</span>
            <strong>{rand(priceOf(access, g)!)}</strong>
          </button>
        ))}
      </div>
      {!seesAllStats(access) && <p>Either way, you also get your averages and your friends' stats.</p>}
      <p className="quiet">You pay on the Payfast site. We never see your card details.</p>
    </Sheet>
  )
}

/** Where Payfast sends people back to. Payfast tells our server about the payment separately, often a little later. */
export function PayPage({ id, me, refresh, open, goHome }: {
  id: string
  me: Me | null
  refresh: () => Promise<void>
  open: (code: string) => void
  goHome: () => void
}) {
  const [item, setItem] = useState<Item | null>(null)
  const [state, setState] = useState<'waiting' | 'slow' | 'paid'>('waiting')
  const [problem, setProblem] = useState<string | null>(null)
  const userId = me?.user?.id
  const game = me?.games[0]

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let tries = 0
    const look = async () => {
      try {
        const payment = await api<{ item: Item; paid: boolean }>('GET', `/payments/${id}`)
        if (stopped) return
        setItem(payment.item)
        setProblem(null)
        if (payment.paid) {
          setState('paid')
          return void refresh()
        }
      } catch (err) {
        if (stopped) return
        setProblem(messageOf(err))
        // Signed out, or another account's payment. Asking again won't help.
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) return
      }
      if (++tries >= 20) setState('slow')
      timer = setTimeout(look, tries < 20 ? 2000 : 15_000)
    }
    void look()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id, userId, refresh])

  return (
    <main className="narrow">
      <h1>{state === 'paid' ? 'Paid. Thank you!' : 'Checking your payment'}</h1>
      {problem ? (
        <Notice>{problem}</Notice>
      ) : (
        <p role="status">
          {state === 'paid' && (item === 'all' ? 'All six games are unlocked.' : `${GAME_NAME[item as GameName]} is unlocked.`)}
          {state === 'waiting' && 'This takes a few seconds.'}
          {state === 'slow' &&
            "Payfast hasn't confirmed it yet. It can take a few minutes. If you paid, don't pay again: your game unlocks by itself."}
        </p>
      )}
      {game && (
        <button className="primary" onClick={() => open(game)}>
          Back to game {game}
        </button>
      )}
      <button className={game ? '' : 'primary'} onClick={goHome}>
        Go to the start page
      </button>
    </main>
  )
}
