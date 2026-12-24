import type { ReactNode } from 'react'
import type { Me } from '../../shared/api.ts'
import type { Action, GameView } from '../../shared/game.ts'
import type { Hit } from '../../shared/sevens.ts'
import { SureButton } from './ui.tsx'

export const HIT_NAME: Record<Hit, string> = { 1: 'Single', 2: 'Double', 3: 'Treble' }

/** What the scoreboard games, all but Battle Darts, have in common. */
export type ScoreboardProps = {
  game: GameView
  isHost: boolean
  me: Me | null
  busy: boolean
  send: (action: Action) => Promise<void>
  goHome: () => void
}

/** Lets a slip be fixed until the next side has finished its round. */
export function TakeBack({ game, busy, send }: ScoreboardProps) {
  const id = (game.killer ?? game.x01 ?? game.kricket ?? game.sevens)?.undoSideId
  if (!id) return null
  const label = id === game.mySideId ? 'Change my last round' : `Change ${game.sides.find((s) => s.id === id)!.name}'s last round`
  return <SureButton label={label} sure="Tap again to take it back" disabled={busy} onSure={() => send({ type: 'undo_round' })} />
}

/** The top of one side's column. */
export function SideHead({ game, sideId, total, note }: {
  game: GameView
  sideId: string
  total: number
  /** Shown in place of whose side it is. */
  note?: string
}) {
  const side = game.sides.find((s) => s.id === sideId)!
  const mine = game.mode === 'teams' ? 'Your team' : 'You'
  return (
    <th scope="col" className={`${sideId === game.turnSideId ? 'up' : ''} ${side.out ? 'out' : ''}`}>
      <span className="side-name">{side.name}</span>
      {game.mode === 'teams' && (
        <small className="team-names">
          {game.seats.filter((s) => side.seatIds.includes(s.id) && !s.gone).map((s) => s.name).join(', ')}
        </small>
      )}
      <span className="total">{total}</span>
      <small>{side.out ? 'Left' : (note ?? (sideId === game.mySideId ? mine : '\u00a0'))}</small>
    </th>
  )
}

export function WinnerScreen({ how, children, ...props }: ScoreboardProps & { how: string; children: ReactNode }) {
  const { game, isHost, me, busy, send, goHome } = props
  const winner = game.sides.find((s) => s.id === game.winnerId)
  // A game that everyone left has no winner either, but it isn't a tie.
  const result = game.kricket?.match.result ?? game.sevens?.result
  const tied = result === 'tied'
  const won = !!winner && winner.id === game.mySideId
  const host = game.seats.find((s) => s.id === game.hostSeatId)
  return (
    <>
      <div className={won ? 'status win' : 'status'}>
        <h1>{won ? 'You win' : winner ? `${winner.name} wins` : tied ? "It's a tie" : 'Game over'}</h1>
        {(winner || tied) && <p>{how}</p>}
      </div>
      {children}
      <TakeBack {...props} />
      <div className="foot">
        {isHost && me?.user ? (
          <button className="primary" disabled={busy} onClick={() => send({ type: 'rematch' })}>
            Set up a rematch
          </button>
        ) : (
          <p className="quiet">
            {isHost ? 'Only a registered member can start a rematch.' : `${host?.name} can set up a rematch.`}
          </p>
        )}
        <button onClick={goHome}>Go to the start page</button>
      </div>
    </>
  )
}
