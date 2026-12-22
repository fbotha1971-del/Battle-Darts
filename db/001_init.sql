-- Battle Darts lives in its own schema, which Supabase's public web API does
-- not expose. Only the app's server connects, as the battle_darts_app role.
create schema battle_darts;

create table battle_darts.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- One row per browser. user_id is null for guests.
create table battle_darts.sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  user_id uuid references battle_darts.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index sessions_user_id on battle_darts.sessions (user_id);

-- state holds every player's secret numbers.
create table battle_darts.games (
  code text primary key,
  state jsonb not null,
  version integer not null default 1,
  created_by uuid references battle_darts.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_created_by on battle_darts.games (created_by);

-- Who sits in which seat, so a player gets back in after losing signal.
create table battle_darts.members (
  game_code text not null references battle_darts.games (code) on delete cascade,
  seat_id text not null,
  session_id uuid references battle_darts.sessions (id) on delete set null,
  user_id uuid references battle_darts.users (id) on delete set null,
  primary key (game_code, seat_id)
);
create index members_session_id on battle_darts.members (session_id);
create index members_user_id on battle_darts.members (user_id);

-- The password is set separately, never in this file.
do $$
begin
  if not exists (select from pg_roles where rolname = 'battle_darts_app') then
    create role battle_darts_app login noinherit;
  end if;
end $$;
grant usage on schema battle_darts to battle_darts_app;
grant select, insert, update, delete on all tables in schema battle_darts to battle_darts_app;

alter table battle_darts.users enable row level security;
alter table battle_darts.sessions enable row level security;
alter table battle_darts.games enable row level security;
alter table battle_darts.members enable row level security;
create policy app on battle_darts.users to battle_darts_app using (true) with check (true);
create policy app on battle_darts.sessions to battle_darts_app using (true) with check (true);
create policy app on battle_darts.games to battle_darts_app using (true) with check (true);
create policy app on battle_darts.members to battle_darts_app using (true) with check (true);
