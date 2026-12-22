-- ============================================================================
--  Budget Assistant - Supabase setup
--  Run this once in your Supabase project: SQL Editor -> New query -> paste -> Run
--  Every table is locked with Row Level Security: a signed-in user can only
--  ever see or change their own rows.
-- ============================================================================

create table if not exists public.transactions (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date        date not null,
  description text not null,
  original_description text,                   -- the bank's wording, if you renamed it
  bank_category text,
  category_source text,
  merchant    text,
  amount      numeric(12,2) not null,          -- negative = money out
  category    text not null default 'Uncategorized',
  account     text,
  source      text,                             -- file it was imported from
  notes       text,
  updated_at  timestamptz not null default now()
);
create index if not exists transactions_user_date on public.transactions (user_id, date desc);

create table if not exists public.budgets (
  id            text primary key,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category      text not null,
  monthly_limit numeric(12,2) not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.debts (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  kind        text,                               -- credit_card, loan, ...
  account     text,                               -- the account it's imported as, e.g. "PenFed Auto Loan"
  balance     numeric(12,2),
  apr         numeric(6,3),
  min_payment numeric(12,2),
  due_day     int check (due_day between 1 and 31),
  closing_day int check (closing_day between 1 and 31), -- credit cards: statement closing day
  credit_limit numeric(12,2),                          -- credit cards
  original_amount numeric(12,2),                       -- loans: amount financed + add-ons
  start_date  date,                                     -- loans
  term_months int,                                      -- loans
  balance_as_of date,                                   -- date the balance was last updated
  payee       text,                                     -- how payments show up in your bank, e.g. "HMG 9627"
  exclude_from_plan boolean not null default false,     -- left out of the payoff plan (e.g. mortgage)
  min_mode    text,                                     -- cards: 'calc' (default) or 'fixed'
  min_pct     numeric(5,2),                             -- cards: minimum = this % of balance + interest…
  min_floor   numeric(8,2),                             -- …but at least this much
  updated_at  timestamptz not null default now()
);

-- If you ran an older version of this file, this adds the newer debt columns
alter table public.debts alter column balance drop not null;
alter table public.debts alter column apr drop not null;
alter table public.debts alter column min_payment drop not null;
alter table public.transactions add column if not exists original_description text;
alter table public.transactions add column if not exists bank_category text;   -- the bank's own category, if the file had one
alter table public.transactions add column if not exists category_source text; -- 'bank' while it's still the bank's guess
alter table public.debts add column if not exists account text;
alter table public.debts add column if not exists closing_day int;
alter table public.debts add column if not exists credit_limit numeric(12,2);
alter table public.debts add column if not exists original_amount numeric(12,2);
alter table public.debts add column if not exists start_date date;
alter table public.debts add column if not exists term_months int;
alter table public.debts add column if not exists balance_as_of date;
alter table public.debts add column if not exists payee text;
alter table public.debts add column if not exists exclude_from_plan boolean not null default false;
alter table public.debts add column if not exists min_mode text;
alter table public.debts add column if not exists min_pct numeric(5,2);
alter table public.debts add column if not exists min_floor numeric(8,2);

create table if not exists public.category_rules (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  match_type  text not null check (match_type in ('merchant', 'contains')),
  pattern     text not null,
  category    text not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.custom_categories (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  kind        text not null default 'spending',       -- spending | saving | income
  updated_at  timestamptz not null default now()
);
alter table public.custom_categories add column if not exists kind text not null default 'spending';

-- Reading plan: your books, a plan per year (with its day-by-day schedule), and what
-- you've read (checked-off days, page reached, 3-line recaps). Claude can add to the log.
create table if not exists public.reading_books (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null,
  author      text,
  pages       integer not null,
  first_page  integer not null default 1,
  track       text not null default 'main',       -- main | side
  unit_label  text,                               -- e.g. lesson, interview
  unit_count  integer,
  note        text,
  plan_year   integer,                            -- null = in your library, not planned yet
  position    integer not null default 0,
  summary     text,                               -- your 1-page summary
  finished_on date,
  updated_at  timestamptz not null default now()
);
alter table public.reading_books add column if not exists cover_url text;  -- the book's cover picture (a web address)

create table if not exists public.reading_plans (
  id             text primary key,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  year           integer not null,
  start_date     date not null,
  end_date       date not null,
  reminder_time  text not null default '09:00',
  catch_up_weeks integer not null default 0,
  daily_limit    numeric not null default 12,    -- pages a day you're comfortable with (main + side)
  minutes_per_page numeric not null default 2.5,
  schedule       jsonb not null default '[]'::jsonb,
  built_on       date,
  updated_at     timestamptz not null default now()
);
create table if not exists public.reading_log (
  id         text primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  done       boolean not null default false,
  main       jsonb,                               -- { bookId, page } reached
  side       jsonb,
  recap      jsonb,                               -- { idea, why, use }
  note       text,                                -- e.g. Sunday: the idea to apply this week
  updated_at timestamptz not null default now()
);

-- Your app settings the phone server needs (one row per user): which deposits aren't
-- paychecks, which charges aren't bills, Hide paid, your time zone, and the two keys
-- for phone access (Claude connector key, private calendar link).
create table if not exists public.app_prefs (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  prefs        jsonb not null default '{}'::jsonb,
  access_key   text unique,        -- Claude connector key ("API key" in Claude)
  calendar_key text unique,        -- the secret part of your calendar link
  updated_at   timestamptz not null default now()
);

-- Savings goals (see src/lib/goals.js)
create table if not exists public.savings_goals (
  id              text primary key,
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name            text not null,
  target          numeric(12,2) not null default 0,
  target_date     date,
  source_type     text not null default 'manual',  -- category | account | manual
  source          text,                             -- the category or account name
  start_date      date,                             -- count money from this day on
  starting_amount numeric(12,2) not null default 0, -- already saved when you set it up
  position        int not null default 0,
  done_at         date,
  updated_at      timestamptz not null default now()
);

-- Your answers to bill-change alerts ("new price", "I cancelled it", "still active")
create table if not exists public.bill_notes (
  id         text primary key,                      -- "bill:<store>"
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  merchant   text not null,
  status     text not null,                          -- price | cancelled | active
  amount     numeric(12,2),
  checked_on date,
  updated_at timestamptz not null default now()
);

-- Recovery codes: one-time codes to set a new password without email. Only a
-- scrambled version (salt + PBKDF2 hash) is stored; the phone server checks them.
create table if not exists public.recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  salt       text not null,
  hash       text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

-- Wrong recovery-code tries, so the server can lock after 5 in an hour.
-- Only the phone server touches this (no access for the app or visitors).
create table if not exists public.recovery_attempts (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  fails        int not null default 0,
  window_start timestamptz not null default now()
);
revoke all on public.recovery_attempts from anon, authenticated;
grant select, insert, update, delete on public.recovery_attempts to service_role;
alter table public.recovery_attempts enable row level security;

-- What you deleted, and when, so every device deletes it too (otherwise a device
-- that still has its copy would upload it again on its next sync)
create table if not exists public.deleted_items (
  id         text primary key,                    -- "<table>:<item id>"
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  table_name text not null,
  item_id    text not null,
  deleted_at timestamptz not null default now()
);

-- ── Row Level Security ──────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['transactions', 'budgets', 'debts', 'category_rules', 'custom_categories', 'app_prefs', 'reading_books', 'reading_plans', 'reading_log', 'deleted_items', 'recovery_codes', 'savings_goals', 'bill_notes'] loop
    -- Supabase no longer opens new tables to the app automatically (2026): allow your
    -- signed-in account and the phone server only. Anonymous visitors get nothing.
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- ── Keep awake ───────────────────────────────────────────────────────────────
-- Supabase pauses free projects after about a week without database activity.
-- A daily GitHub job calls this (it only answers 1; it can't read any of your data).
create or replace function public.keep_alive() returns integer
  language sql stable
  as $$ select 1 $$;
revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
