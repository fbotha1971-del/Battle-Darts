import { useCallback, useEffect, useState } from 'react'
import type { Me } from '../../shared/api.ts'
import { api, messageOf, useGame } from './api.ts'
import { Home } from './Home.tsx'
import { JoinForm, Lobby } from './Lobby.tsx'
import { Play } from './Play.tsx'
import { NoGame } from './ui.tsx'
import { Watch } from './Watch.tsx'

/** /g/CODE plays a game, /w/CODE only watches it. */
function placeFromUrl() {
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

  const go = (next: string | null, kind: 'g' | 'w' = 'g') => {
    history.pushState(null, '', next ? `/${kind}/${next}` : '/')
    setPlace(placeFromUrl())
    scrollTo(0, 0)
  }

  if (place?.watch) return <Watch key={place.code} code={place.code} goHome={() => go(null)} />
  if (place) {
    const { code } = place
    return <Game key={code} code={code} me={me} refresh={refresh} watch={() => go(code, 'w')} goHome={() => go(null)} />
  }
  return <Home me={me} error={error} refresh={refresh} open={(code) => go(code)} />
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
