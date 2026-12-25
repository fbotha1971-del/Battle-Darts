-- What members have paid for, and which of their free games they have used.
create table battle_darts.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references battle_darts.users (id) on delete set null,
  -- 'all', or the name of one game.
  item text not null,
  amount_cents integer not null check (amount_cents > 0),
  -- Set to 'refunded' by hand after giving money back. That locks the item again.
  status text not null default 'pending' check (status in ('pending', 'paid', 'refunded')),
  -- Paid with Payfast's test money. Never counts on a server that takes real money.
  sandbox boolean not null,
  payfast_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index payments_user_id on battle_darts.payments (user_id);

-- One row per free game started. Starting an unlocked game adds nothing here.
create table battle_darts.free_games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references battle_darts.users (id) on delete cascade,
  game text not null,
  started_at timestamptz not null default now()
);
create index free_games_user_id on battle_darts.free_games (user_id);

grant select, insert, update, delete on battle_darts.payments, battle_darts.free_games to battle_darts_app;

alter table battle_darts.payments enable row level security;
alter table battle_darts.free_games enable row level security;
create policy app on battle_darts.payments to battle_darts_app using (true) with check (true);
create policy app on battle_darts.free_games to battle_darts_app using (true) with check (true);
