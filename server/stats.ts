import type { Pool } from 'pg'
import type { FriendStats, GameStats, GuestScore, Person, Stats } from '../shared/api.ts'
import { GAMES, RuleError, upgrade, type GameName, type GameState } from '../shared/game.ts'
import { resultsOf } from '../shared/results.ts'

type Db = { query: Pool['query'] }

const LAST_GUESTS = 3
const MAX_SUGGESTIONS = 5

/** Keeps the result of a finished game. Runs in the same transaction as the move that ended it. */
async function saveResult(tx: Db, state: GameState, finishedAt: Date) {
  const players = resultsOf(state)
  if (players.length === 0) return
  const { rows } = await tx.query(
    'insert into battle_darts.results (game_code, game, finished_at) values ($1, $2, $3) returning id',
    [state.code, state.game, finishedAt],
  )
  // Someone who joined as a guest and then signed in on the same phone counts as that member.
  await tx.query(
    `insert into battle_darts.result_players
       (result_id, seat_id, user_id, name, side, outcome, score, points, turns, wickets)
     select $1, p."seatId", coalesce(m.user_id, s.user_id), p.name, p.side, p.outcome, p.score, p.points, p.turns, p.wickets
       from jsonb_to_recordset($2::jsonb) as p
              ("seatId" text, name text, side int, outcome text, score int, points int, turns int, wickets int)
       left join battle_darts.members m on m.game_code = $3 and m.seat_id = p."seatId"
       left join battle_darts.sessions s on s.id = m.session_id`,
    [rows[0].id, JSON.stringify(players), state.code],
  )
}

/** Call with every change to a game, so that its result follows what happened. */
export async function trackResult(tx: Db, before: GameState, after: GameState) {
  if (before.phase !== 'over' && after.phase === 'over') await saveResult(tx, after, new Date())
  // The last round was taken back, so the game isn't finished after all. A rematch goes to the lobby instead.
  if (before.phase === 'over' && after.phase === 'throwing') {
    await tx.query(
      `delete from battle_darts.results where id =
         (select id from battle_darts.results where game_code = $1 order by finished_at desc limit 1)`,
      [after.code],
    )
  }
}

/** Saves results for games that finished before the app kept them. */
export async function saveMissingResults(db: Pool) {
  const missing = `g.state->>'phase' = 'over'
    and not exists (select from battle_darts.results r where r.game_code = g.code)`
  const { rows: codes } = await db.query(`select g.code from battle_darts.games g where ${missing}`)
  for (const { code } of codes) {
    const tx = await db.connect()
    try {
      await tx.query('begin')
      await tx.query('select from battle_darts.games where code = $1 for update', [code])
      // Look again now that the game is locked, because it may just have been saved.
      const { rows } = await tx.query(
        `select g.state, g.updated_at from battle_darts.games g where g.code = $1 and ${missing}`, [code])
      if (rows[0]) await saveResult(tx as unknown as Db, upgrade(rows[0].state), rows[0].updated_at)
      await tx.query('commit')
    } catch (err) {
      await tx.query('rollback').catch(() => {})
      console.error('could not save the result of', code, err)
    } finally {
      tx.release()
    }
  }
}

async function gameStats(db: Db, userId: string): Promise<GameStats[]> {
  const { rows } = await db.query(
    `select r.game, count(*)::int as played, (count(*) filter (where p.outcome = 'won'))::int as won,
            sum(p.score)::int as score, sum(p.points)::int as points, sum(p.turns)::int as turns, sum(p.wickets)::int as wickets
       from battle_darts.result_players p join battle_darts.results r on r.id = p.result_id
      where p.user_id = $1 group by r.game`,
    [userId],
  )
  const average = (game: GameName, row: any): number | null => {
    if (game === '501' || game === '301') return row.turns ? row.points / row.turns : null
    return (game === 'sevens' ? row.score : row.points) / row.played
  }
  return GAMES.flatMap((game) => {
    const row = rows.find((r) => r.game === game)
    if (!row) return []
    const wickets = game === 'kricket' ? row.wickets / row.played : null
    return [{ game, played: row.played, won: row.won, average: average(game, row), wickets }]
  })
}

async function lastGuests(db: Db, userId: string): Promise<GuestScore[]> {
  const { rows } = await db.query(
    `select * from (
       select distinct on (lower(g.name)) g.name, r.game, r.finished_at as "finishedAt", g.score, g.outcome,
              me.score as "myScore", g.side = me.side as partner
         from battle_darts.result_players me
         join battle_darts.results r on r.id = me.result_id
         join battle_darts.result_players g on g.result_id = r.id
        where me.user_id = $1 and g.user_id is null
        order by lower(g.name), r.finished_at desc
     ) latest order by "finishedAt" desc, name limit $2`,
    [userId, LAST_GUESTS],
  )
  return rows
}

/** SQL: users a and b have finished a game together. */
const playedTogether = (a: string, b: string) =>
  `exists (select from battle_darts.result_players x join battle_darts.result_players y on y.result_id = x.result_id
            where x.user_id = ${a} and y.user_id = ${b})`

/** `full` is false for members who haven't paid, who see wins but no averages. */
export async function statsFor(db: Db, userId: string, full: boolean): Promise<Stats> {
  const [games, guests, links, suggestions] = await Promise.all([
    gameStats(db, userId),
    lastGuests(db, userId),
    // An email address alone must not reveal the name behind it, so until they accept, show what was typed in.
    db.query(
      `select u.id, f.accepted_at is not null as accepted, f.from_id = $1 as mine,
              case when f.accepted_at is null and f.from_id = $1 and not ${playedTogether('$1', 'u.id')}
                   then u.email else u.name end as name
         from battle_darts.friends f
         join battle_darts.users u on u.id = case when f.from_id = $1 then f.to_id else f.from_id end
        where $1 in (f.from_id, f.to_id) order by lower(u.name)`,
      [userId],
    ),
    db.query(
      `select u.id, u.name
         from battle_darts.result_players me
         join battle_darts.results r on r.id = me.result_id
         join battle_darts.result_players p on p.result_id = r.id and p.user_id <> $1
         join battle_darts.users u on u.id = p.user_id
        where me.user_id = $1
          and not exists (select from battle_darts.friends f
                           where (f.from_id, f.to_id) in (($1, u.id), (u.id, $1)))
        group by u.id order by max(r.finished_at) desc limit $2`,
      [userId, MAX_SUGGESTIONS],
    ),
  ])
  const people = (keep: (link: any) => boolean): Person[] => links.rows.filter(keep).map(({ id, name }) => ({ id, name }))
  return {
    locked: !full,
    games: full ? games : games.map((g) => ({ ...g, average: null, wickets: null })),
    guests,
    friends: people((l) => l.accepted),
    requests: people((l) => !l.accepted && !l.mine),
    sent: people((l) => !l.accepted && l.mine),
    suggestions: suggestions.rows,
  }
}

export async function countRequests(db: Db, userId: string): Promise<number> {
  const { rows } = await db.query(
    'select count(*)::int as n from battle_darts.friends where to_id = $1 and accepted_at is null', [userId])
  return rows[0].n
}

const checkId = (id: unknown) => {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(id))) throw new RuleError('That player is not there.')
  return String(id)
}

/** Only for friends who have both agreed. */
export async function friendStats(db: Db, userId: string, friendId: unknown): Promise<FriendStats> {
  const id = checkId(friendId)
  const { rows } = await db.query(
    `select u.name from battle_darts.friends f join battle_darts.users u on u.id = $2
      where (f.from_id, f.to_id) in (($1, $2), ($2, $1)) and f.accepted_at is not null`,
    [userId, id],
  )
  if (!rows[0]) throw new RuleError('You can only see the stats of your friends.')
  return { name: rows[0].name, games: await gameStats(db, id) }
}

/** Asks someone by email, or by id if they have played together. Asking someone who already asked you accepts. */
export async function askFriend(db: Db, userId: string, body: any) {
  const byId = body?.userId !== undefined
  const { rows } = byId
    ? await db.query(`select u.id from battle_darts.users u where u.id = $2 and ${playedTogether('$1', 'u.id')}`, [
        userId, checkId(body.userId),
      ])
    : await db.query('select id from battle_darts.users where email = $1', [String(body?.email ?? '').trim().toLowerCase()])
  const id = rows[0]?.id
  if (!id) throw new RuleError(byId ? 'That player is not there.' : 'Nobody has an account with that email. Invite them to the app first.')
  if (id === userId) throw new RuleError("That's your own email.")
  if (await acceptFriend(db, userId, id)) return
  await db.query('insert into battle_darts.friends (from_id, to_id) values ($1, $2) on conflict do nothing', [userId, id])
}

/** Returns whether there was a request to accept. */
export async function acceptFriend(db: Db, userId: string, friendId: unknown): Promise<boolean> {
  const { rowCount } = await db.query(
    'update battle_darts.friends set accepted_at = now() where from_id = $2 and to_id = $1 and accepted_at is null',
    [userId, checkId(friendId)],
  )
  return rowCount === 1
}

/** Ends a friendship, turns down a request, or takes one back. */
export async function removeFriend(db: Db, userId: string, friendId: unknown) {
  await db.query('delete from battle_darts.friends where (from_id, to_id) in (($1, $2), ($2, $1))', [
    userId, checkId(friendId),
  ])
}
