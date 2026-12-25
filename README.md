# Battle Darts

A darts game based on Battleships, played on a real dartboard with a phone each, or one per team.
Everyone gets three secret numbers. Two darts in a number in one turn, or a
double or treble, closes it. Last one standing wins.

The host can also pick Killer: a chalk scoreboard for one against one or two
teams of 2, 3 or 4, where each side marks its own
column and types in its score each round, in an Easy or a Pro version. 501 and 301
use the same two sides: type in each round's score, count down and finish on a double.
In Kricket one side bats for runs while the other bowls 1 to 10 in order, then they swap.
In 7's both sides throw at 1 up to 7, and pay for missing the 3, 5 or 7.
The 6 counts double, and if both miss the 7 they throw at it again.

## How it fits together

- `shared/game.ts` holds the Battle Darts rules, the lobby and the turn order as
  pure functions. `viewFor` decides what
  each player may see. The full state contains everyone's secret numbers and
  must never leave the server.
- `/w/CODE` is the spectator page. It asks the server for `viewFor` without a seat, even when a player
  opens it, so it gets hits and misses but never a number still in play.
- `shared/killer.ts` holds the Killer rules. Only the rounds are stored; marks and
  totals are worked out from them.
- `shared/x01.ts` holds the 501 and 301 rules, in the same way.
- `shared/kricket.ts` holds the Kricket rules, in the same way.
- `shared/sevens.ts` holds the rules of 7's, in the same way.
- `shared/results.ts` works out how everyone did in a finished game. `server/stats.ts` saves that when a
  game ends, takes it back if the last round is undone, and adds it up for the stats page at `/stats`.
  Only friends who have both agreed see each other's stats.
- `shared/pricing.ts` holds the prices, the number of free games and what paying unlocks. `server/payments.ts`
  checks it when a game starts, and `server/payfast.ts` talks to Payfast. A game unlocks only when Payfast's
  own notification arrives, never because someone came back to the `/pay/...` page.
- `server/` is an Express app. It stores each game as one row in Postgres
  (Supabase) and streams changes to phones with server-sent events.
- `client/` is a React app that can be added to a phone's home screen.
  `client/src/update.ts` reloads it when a newer version is live, but never while
  darts are entered and not yet sent. There is no service worker, on purpose.
  `client/src/Scan.tsx` reads a game's QR code in the app, so home screen players don't end up in the browser.

The list of connected phones is kept in memory, so run **one replica** only.

## Run it locally

You need Node 22 and Postgres.

```sh
npm install
psql "$ADMIN_DATABASE_URL" -f db/001_init.sql   # creates the schema and the battle_darts_app role
psql "$ADMIN_DATABASE_URL" -f db/002_stats.sql  # adds the tables for stats and friends
psql "$ADMIN_DATABASE_URL" -f db/003_payments.sql  # adds the tables for payments and free games
psql "$ADMIN_DATABASE_URL" -c "alter role battle_darts_app password 'local'"

export DATABASE_URL=postgres://battle_darts_app:local@localhost:5432/postgres
npm run dev:server   # port 3000
npm run dev:client   # port 5173, proxies the API
```

New files in `db/` have to be run on the live database before the code that needs them goes live.

## Check it

```sh
npm run typecheck
TEST_DATABASE_URL=$DATABASE_URL npm test
```

Without `TEST_DATABASE_URL`, only the rules are tested.

## Settings

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | Connection string for the `battle_darts_app` role. Required. |
| `PORT` | Port to listen on. Defaults to 3000. |
| `PAYFAST_MERCHANT_ID` | Turns charging on. Without it, everyone plays free. |
| `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE` | From the Payfast dashboard. Required once charging is on. |
| `CHARGE_FROM` | Date and time, such as `2027-01-15T00:00:00Z`. Members who registered earlier keep everything free. Required once charging is on. |
| `PAYFAST_SANDBOX` | `true` uses Payfast's test site and test money. |

To refund someone, pay them back in Payfast, then set the row in `battle_darts.payments` to `refunded`.

Railway builds with `npm run build` and starts with `npm start`. The health check is `/healthz`.
