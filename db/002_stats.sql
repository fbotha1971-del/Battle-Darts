-- Finished games, kept for player stats, and who is friends with whom.
-- A rematch wipes the game's own row, so results can't be read back from games.
create table battle_darts.results (
  id uuid primary key default gen_random_uuid(),
  game_code text references battle_darts.games (code) on delete set null,
  game text not null,
  finished_at timestamptz not null default now()
);
create index results_game_code on battle_darts.results (game_code);

-- One row per player. user_id is null for guests.
create table battle_darts.result_players (
  result_id uuid not null references battle_darts.results (id) on delete cascade,
  seat_id text not null,
  user_id uuid references battle_darts.users (id) on delete set null,
  name text not null,
  side integer not null,
  outcome text not null check (outcome in ('won', 'lost', 'tied')),
  -- What the side ended on: points, runs, or what was left in 501, 301 and Battle Darts.
  score integer not null,
  -- What this player threw. In Battle Darts, the numbers their side knocked out.
  points integer not null,
  turns integer not null,
  wickets integer not null,
  primary key (result_id, seat_id)
);
create index result_players_user_id on battle_darts.result_players (user_id);

-- A request until accepted_at is set. There is at most one row per pair.
create table battle_darts.friends (
  from_id uuid not null references battle_darts.users (id) on delete cascade,
  to_id uuid not null references battle_darts.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create unique index friends_pair on battle_darts.friends (least(from_id, to_id), greatest(from_id, to_id));
create index friends_to_id on battle_darts.friends (to_id);

grant select, insert, update, delete
  on battle_darts.results, battle_darts.result_players, battle_darts.friends to battle_darts_app;

alter table battle_darts.results enable row level security;
alter table battle_darts.result_players enable row level security;
alter table battle_darts.friends enable row level security;
create policy app on battle_darts.results to battle_darts_app using (true) with check (true);
create policy app on battle_darts.result_players to battle_darts_app using (true) with check (true);
create policy app on battle_darts.friends to battle_darts_app using (true) with check (true);
