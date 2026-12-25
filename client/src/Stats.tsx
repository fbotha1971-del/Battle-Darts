import { useCallback, useEffect, useState } from 'react'
import type { FriendStats, GameStats, GuestScore, Me, Person, Stats } from '../../shared/api.ts'
import { GAME_NAME, type GameName } from '../../shared/game.ts'
import { api, messageOf } from './api.ts'
import { SignIn } from './Home.tsx'
import { PaySheet } from './Pay.tsx'
import { Notice, Sheet, SureButton } from './ui.tsx'

type Props = {
  me: Me | null
  error: string | null
  refresh: () => Promise<void>
  goHome: () => void
}

export function StatsPage({ me, error, refresh, goHome }: Props) {
  return (
    <main>
      <header className="bar">
        <button className="plain" onClick={goHome}>
          Home
        </button>
      </header>
      <h1>Stats and friends</h1>
      <Notice>{error}</Notice>
      {me?.user && <MyStats key={me.user.id} me={me} />}
      {me && !me.user && (
        <section>
          <p>Sign in to see your stats.</p>
          <SignIn done={refresh} />
        </section>
      )}
    </main>
  )
}

function MyStats({ me }: { me: Me }) {
  const [paying, setPaying] = useState(false)
  const [stats, setStats] = useState<Stats | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [friend, setFriend] = useState<FriendStats | null>(null)

  const load = useCallback(async () => setStats(await api<Stats>('GET', '/stats')), [])
  useEffect(() => void load().catch((err) => setProblem(messageOf(err))), [load])

  /** Returns whether it worked. */
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true)
    setProblem(null)
    try {
      await job()
      return true
    } catch (err) {
      setProblem(messageOf(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  const post = (path: string, body: object = {}) => run(() => api('POST', path, body).then(load))
  const see = (id: string) => run(async () => setFriend(await api<FriendStats>('GET', `/friends/${id}/stats`)))

  if (!stats) return problem ? <Notice>{problem}</Notice> : <p className="quiet">Adding up your games…</p>
  return (
    <>
      <Notice onClose={() => setProblem(null)}>{problem}</Notice>
      <StatsTable games={stats.games} locked={stats.locked} empty="Finish a game and it shows up here." />
      {stats.locked && (
        <section>
          <p>Unlock a game to see your averages and your friends' stats.</p>
          <button onClick={() => setPaying(true)}>See the prices</button>
        </section>
      )}

      <section>
        <h2>Last guests</h2>
        {stats.guests.length === 0 ? (
          <p className="quiet">The last three people you play with who have no account show here.</p>
        ) : (
          <ul className="people">
            {stats.guests.map((g) => (
              <Guest key={g.name} guest={g} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Friends</h2>
        <p className="quiet">Friends see each other's games, wins and averages. You both have to agree first.</p>
        <ul className="people">
          {stats.requests.map((p) => (
            <li key={p.id}>
              <span className="grow">
                {p.name}
                <small>Wants to be friends</small>
              </span>
              <button className="small primary" disabled={busy} onClick={() => post(`/friends/${p.id}/accept`)}>
                Accept
              </button>
              <button className="small" disabled={busy} onClick={() => post(`/friends/${p.id}/remove`)}>
                Decline
              </button>
            </li>
          ))}
          {stats.friends.map((p) => (
            <li key={p.id}>
              <span className="grow">{p.name}</span>
              <button className="small" disabled={busy} aria-label={`See the stats of ${p.name}`} onClick={() => (stats.locked ? setPaying(true) : see(p.id))}>
                See stats
              </button>
              <SureButton label="Remove" sure="Tap to remove" disabled={busy} onSure={() => post(`/friends/${p.id}/remove`)} />
            </li>
          ))}
          {stats.sent.map((p) => (
            <li key={p.id}>
              <span className="grow">
                {p.name}
                <small>Hasn't answered yet</small>
              </span>
              <button className="small" disabled={busy} onClick={() => post(`/friends/${p.id}/remove`)}>
                Take back
              </button>
            </li>
          ))}
        </ul>
        <AskByEmail busy={busy} ask={(email) => post('/friends', { email })} />
        {stats.suggestions.length > 0 && (
          <Suggestions people={stats.suggestions} busy={busy} ask={(userId) => post('/friends', { userId })} />
        )}
      </section>

      {paying && me.access && <PaySheet access={me.access} onClose={() => setPaying(false)} />}
      {friend && (
        <Sheet title={friend.name} onClose={() => setFriend(null)}>
          <StatsTable games={friend.games} empty={`${friend.name} hasn't finished a game yet.`} />
        </Sheet>
      )}
    </>
  )
}

const AVERAGE: Record<GameName, string> = {
  battle: 'knocked out a game',
  killer: 'points a game',
  501: 'points a turn',
  301: 'points a turn',
  kricket: 'runs a game',
  sevens: 'final score',
}

const oneDecimal = (n: number) => n.toLocaleString('en', { maximumFractionDigits: 1 })

function StatsTable({ games, empty, locked }: { games: GameStats[]; empty: string; locked?: boolean }) {
  if (games.length === 0) return <p className="quiet">{empty}</p>
  const total = (key: 'won' | 'played') => games.reduce((sum, g) => sum + g[key], 0)
  return (
    <section>
      <h2>
        {total('won')} won out of {total('played')} played
      </h2>
      <table className="stats">
        <thead>
          <tr>
            <th scope="col">Game</th>
            <th scope="col">Won</th>
            <th scope="col">Played</th>
            {!locked && <th scope="col">Average</th>}
          </tr>
        </thead>
        <tbody>
          {games.map((g) => (
            <tr key={g.game}>
              <th scope="row">{GAME_NAME[g.game]}</th>
              <td>{g.won}</td>
              <td>{g.played}</td>
              {!locked && (
                <td>
                  {g.average === null ? '–' : oneDecimal(g.average)}
                  <small>{AVERAGE[g.game]}</small>
                  {g.wickets !== null && <small>{oneDecimal(g.wickets)} wickets a game</small>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function scoreText(game: GameName, score: number) {
  if (game === 'battle') return score === 1 ? '1 number left' : `${score} numbers left`
  if (game === '501' || game === '301') return `${score} left`
  return game === 'kricket' ? `${score} runs` : `${score} points`
}

function Guest({ guest: g }: { guest: GuestScore }) {
  const day = new Date(g.finishedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const result = g.outcome === 'tied' ? 'Tied' : g.outcome === 'won' ? 'Won' : 'Lost'
  return (
    <li>
      <span className="grow">
        {g.name}
        <small>
          {GAME_NAME[g.game]}, {day}. {g.partner ? `${result} on your side.` : `${result} against you.`}
        </small>
      </span>
      <span>
        {scoreText(g.game, g.score)}
        {!g.partner && <small>You: {scoreText(g.game, g.myScore)}</small>}
      </span>
    </li>
  )
}

function AskByEmail({ busy, ask }: { busy: boolean; ask: (email: string) => Promise<boolean> }) {
  const [email, setEmail] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void ask(email).then((ok) => ok && setEmail(''))
      }}
    >
      <label>
        Add a friend by email
        <span className="row">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
          <button disabled={busy || !email.trim()}>Ask</button>
        </span>
        <small>The email they signed up with</small>
      </label>
    </form>
  )
}

function Suggestions({ people, busy, ask }: { people: Person[]; busy: boolean; ask: (id: string) => Promise<boolean> }) {
  return (
    <>
      <h3>Members you played with</h3>
      <ul className="people">
        {people.map((p) => (
          <li key={p.id}>
            <span className="grow">{p.name}</span>
            <button className="small" disabled={busy} aria-label={`Ask ${p.name} to be friends`} onClick={() => ask(p.id)}>
              Ask to be friends
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
