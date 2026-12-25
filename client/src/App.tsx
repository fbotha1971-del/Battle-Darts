import { useCallback, useEffect, useState } from 'react'
import type { Me } from '../../shared/api.ts'
import { api, messageOf, useGame } from './api.ts'
import { Home } from './Home.tsx'
import { JoinForm, Lobby } from './Lobby.tsx'
import { Play } from './Play.tsx'
import { PayPage } from './Pay.tsx'
import { StatsPage } from './Stats.tsx'
import { NoGame } from './ui.tsx'
import { Watch } from './Watch.tsx'

type Place = 'stats' | { payment: string } | { code: string; watch: boolean } | null

/** /g/CODE plays a game, /w/CODE only watches it. */
function placeFromUrl(): Place {
  if (/^\/stats\/?$/.test(location.pathname)) return 'stats'
  const payment = location.pathname.match(/^\/pay\/([0-9a-f-]{36})\/?$/i)?.[1]
  if (payment) return { payment }
  const [, kind, code] = location.pathname.match(/^\/([gw])\/([a-z]{5})\/?$/i) ?? []
  return code ? { code: code.toUpperCase(), watch: kind!.toLowerCase() === 'w' } : null
}

export function App() {
  const [place, setPlace] = useState(placeFromUrl)
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/me'))
      setError(null)
    } catch (err) {
      setError(messageOf(err))
    }
  }, [])

  useEffect(() => void refresh(), [refresh, place])
  useEffect(() => {
    const onPop = () => setPlace(placeFromUrl())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  // They may have paid in another window.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const go = (path: string) => {
    history.pushState(null, '', path)
    setPlace(placeFromUrl())
    scrollTo(0, 0)
  }

  if (place === 'stats') return <StatsPage me={me} error={error} refresh={refresh} goHome={() => go('/')} />
  if (place && 'payment' in place) {
    return <PayPage id={place.payment} me={me} refresh={refresh} open={(code) => go(`/g/${code}`)} goHome={() => go('/')} />
  }
  if (place?.watch) return <Watch key={place.code} code={place.code} goHome={() => go('/')} />
  if (place) {
    const { code } = place
    return <Game key={code} code={code} me={me} refresh={refresh} watch={() => go(`/w/${code}`)} goHome={() => go('/')} />
  }
  return <Home me={me} error={error} refresh={refresh} open={(code) => go(`/g/${code}`)} openStats={() => go('/stats')} />
}

function Game({ code, me, refresh, watch, goHome }: {
  code: string
  me: Me | null
  refresh: () => Promise<void>
  watch: () => void
  goHome: () => void
}) {
  const live = useGame(code)
  if (live.missing) return <NoGame code={code} goHome={goHome} />
  if (!live.snap) return <main className="narrow quiet">Opening game {code}…</main>

  const { game } = live.snap
  if (!game.mySeatId) return <JoinForm snap={live.snap} me={me} joined={live.reopen} watch={watch} goHome={goHome} />
  if (game.phase === 'lobby') return <Lobby live={live} snap={live.snap} me={me} refresh={refresh} goHome={goHome} />
  return <Play live={live} snap={live.snap} me={me} goHome={goHome} />
}
