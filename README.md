# Transferly

A simulated banking app: register, open accounts with virtual rupee balances, send money to any account number and follow every transaction.

**It does not handle real money.** There are no bank, UPI, card or payment integrations.

**Live demo: https://transferly-five.vercel.app**

## Screenshots

| Overview | Review a transfer |
| --- | --- |
| ![Dashboard with total balance, two accounts and recent activity](docs/screenshots/dashboard.png) | ![Review screen showing the amount, masked recipient name and balance after the transfer](docs/screenshots/transfer-review.png) |
| **Receipt** | **Transaction history** |
| ![Receipt for a completed transfer with its reference](docs/screenshots/receipt.png) | ![Transaction history with sent, received and opening balance entries](docs/screenshots/transactions.png) |

## Features

- Email and password sign-up and sign-in, with protected routes
- Up to 10 accounts per user, each with a generated 12-digit number and an optional opening balance
- Transfers by account number with recipient check (masked name) and a review step
- Overdrafts refused by the database, including under concurrent requests
- Safe retries: if the response to a transfer is lost, retrying cannot move the money twice
- Per-account and combined transaction history, paginated
- Responsive: sidebar on desktop, tab bar on mobile

## Stack

Next.js 16 (App Router), React 19, strict TypeScript, Tailwind CSS 4, shadcn/ui, Lucide, React Hook Form, Zod, Supabase (Auth + Postgres + RLS), Vitest, Playwright. Deploys to Vercel.

## Architecture

```
Browser
  -> src/proxy.ts            refreshes the session, redirects signed-out users
  -> Server Components       read data as the signed-in user (RLS applies)
  -> Server Actions          validate with Zod, call Postgres functions  (src/app/actions.ts)
  -> Postgres functions      create_account, transfer_funds, preview_recipient, abandon_transfer
  -> Tables + ledger         the only source of truth for balances
```

No service-role key is used anywhere.

## Database

Defined in [`supabase/migrations`](supabase/migrations).

| Table | Contents |
| --- | --- |
| `profiles` | Name and email, created by a trigger on sign-up |
| `accounts` | Owner, account number, `numeric(19,2)` balance that cannot go below 0, status |
| `transfers` | Source, destination, amount, reference, idempotency key, note |
| `ledger_entries` | Append-only CREDIT/DEBIT rows. An opening balance is a CREDIT with no transfer |

For every account, `balance = sum(credits) - sum(debits)`. The integration tests assert this after each test.

## How a transfer works

`transfer_funds` runs as one database transaction:

1. Takes the user id from `auth.uid()`, never from the request.
2. Validates the amount, note and recipient.
3. Serialises requests from the same user, then returns the original result if this idempotency key was already processed (and refuses the key if the details differ).
4. Locks both account rows in id order, so opposite-direction transfers do not deadlock.
5. Re-checks ownership, status, currency and balance under the lock.
6. Debits, credits, inserts the transfer and its two ledger entries. Any error rolls back all of it.

The browser creates the idempotency key when the review screen opens and keeps it until it gets a definite answer. After a dropped connection the app offers to retry with the same key, or to start over: starting over first cancels the key in the database, so the old request cannot complete later.

## Security

- Row Level Security on all four tables; signed-in users can only `select` their own rows.
- No direct `insert`, `update` or `delete` on money tables. Writes go through `security definer` functions with an empty `search_path`, executable by `authenticated` only.
- A recipient sees the sender's account number and the note; a sender sees a masked recipient name (`A*** R***`) before confirming.
- Any signed-in user can check whether an account number is active and see that masked name. This is inherent to the recipient check, so it is limited to 60 lookups per user per hour.
- Session cookies are `httpOnly`. Supabase is only called from the server.

## Setup

Needs Node.js 22+ (20.12 builds, but supabase-js has deprecated it) and a free [Supabase](https://supabase.com) project.

1. Install:
   ```sh
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in the project URL and **publishable** key (Supabase dashboard > Project Settings > API keys).
3. Apply the schema. Use **one** of these two ways for a given project and stick to it:
   - With the CLI, using the Session pooler connection string from the dashboard's **Connect** dialog:
     ```sh
     npx supabase db push --db-url "postgresql://..."
     ```
   - By hand: run each file in [`supabase/migrations`](supabase/migrations) once, in filename order, in the dashboard's SQL Editor.

   The SQL Editor does not record what it ran. On a project set up by hand, `db push` would try to re-apply everything; run `npx supabase migration repair --status applied <version>` for each applied file first. To see which migrations a project already has, run this in the SQL Editor:
   ```sql
   select
     to_regclass('public.accounts') is not null as "20261217000000_init",
     to_regclass('public.accounts_user_name_key') is not null as "20261217120000_integrity_fixes",
     to_regclass('private.recipient_lookups') is not null as "20261217180000_audit_fixes";
   ```
4. In Supabase, under Authentication:
   - For an instant demo, turn **Confirm email** off. With it on, users must click the emailed link before signing in.
   - Under URL Configuration, set the Site URL and add `http://localhost:3000/auth/callback` (and the production equivalent) to the redirect URLs.
5. Run:
   ```sh
   npm run dev
   ```
6. Optional: after registering, run [`supabase/seed.sql`](supabase/seed.sql) in the SQL editor for two demo accounts.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | Route types + `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run test:integration` | Database tests. Needs `TEST_DATABASE_URL` pointing at a **separate test database** with the migration applied; skipped otherwise. Never point it at production |
| `npm run test:e2e` | Playwright tests against a production build. Signed-in tests need a throwaway user with two accounts, set as `E2E_EMAIL_A` and `E2E_PASSWORD` in `.env.test.local`. The one test that moves ₹1 also needs `E2E_ALLOW_WRITES=1`. To use an installed browser, set `E2E_BROWSER_CHANNEL=msedge` or `chrome` |

GitHub Actions runs typecheck, lint, unit tests and the build on every push.

## Deploying to Vercel

1. Push the repository to GitHub and import it in Vercel.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as environment variables.
3. Deploy, then add `https://<your-domain>/auth/callback` to the Supabase redirect URLs.

## Try it

1. Register, then create **Savings** with ₹50,000 and **Travel** with ₹0.
2. Send ₹5,000 from Savings to Travel ("Or pick one of your accounts").
3. Review and confirm. Savings shows ₹45,000, Travel ₹5,000, and Transactions shows the debit and the credit with one shared reference.
4. Try to send ₹1,00,000 from Savings. The form refuses it, and so does the database if called directly.
5. Register a second user in a private window, create an account, and send money to its number.

## Limitations

- Simulation only, INR only. Anyone can create virtual money through opening balances.
- Demo limits: 10 accounts per user, 200 transfers per user per 24 hours, 60 recipient lookups per user per hour, ₹1 crore per amount.
- No password reset, account closure, transfer reversal or admin interface.
- Email verification is off in the demo project.
- A user who has accounts can't be deleted: the foreign keys keep transaction history intact.
- Free tiers: Supabase pauses inactive projects after about a week, and its built-in email sender is heavily rate-limited.
