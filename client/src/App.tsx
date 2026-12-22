import { useCallback, useEffect, useState } from 'react'
import type { Me } from '../../shared/api.ts'
import { api, messageOf, useGame } from './api.ts'
import { Home } from './Home.tsx'
import { JoinForm, Lobby } from './Lobby.tsx'
import { Play } from './Play.tsx'

const codeFromUrl = () => location.pathname.match(/^\/g\/([a-z]{5})\/?$/i)?.[1]?.toUpperCase() ?? null

export function App() {
  const [code, setCode] = useState(codeFromUrl)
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

  useEffect(() => void refresh(), [refresh, code])
  useEffect(() => {
    const onPop = () => setCode(codeFromUrl())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const go = (next: string | null) => {
    history.pushState(null, '', next ? `/g/${next}` : '/')
    setCode(next)
    scrollTo(0, 0)
  }

  if (code) return <Game key={code} code={code} me={me} refresh={refresh} goHome={() => go(null)} />
  return <Home me={me} error={error} refresh={refresh} open={go} />
}

function Game({ code, me, refresh, goHome }: {
  code: string
  me: Me | null
  refresh: () => Promise<void>
  goHome: () => void
}) {
  const live = useGame(code)
  if (live.missing) {
    return (
      <main className="narrow">
        <h1>No game here</h1>
        <p>There is no game with the code {code}. Check the code with whoever set it up.</p>
        <button className="primary" onClick={goHome}>
          Go to the start page
        </button>
      </main>
    )
  }
  if (!live.snap) return <main className="narrow quiet">Opening game {code}…</main>

  const { game } = live.snap
  if (!game.mySeatId) return <JoinForm snap={live.snap} me={me} joined={live.reopen} goHome={goHome} />
  if (game.phase === 'lobby') return <Lobby live={live} snap={live.snap} me={me} refresh={refresh} goHome={goHome} />
  return <Play live={live} snap={live.snap} me={me} goHome={goHome} />
}
