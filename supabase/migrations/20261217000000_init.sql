-- Transferly: simulated banking schema.
-- All writes to money tables go through the SECURITY DEFINER functions at the bottom.
-- API roles get SELECT on explicit columns only.

create extension if not exists pgcrypto with schema extensions;

create schema private;
revoke all on schema private from public;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 100),
  email text not null,
  created_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  account_number text not null unique check (account_number ~ '^[0-9]{12}$'),
  user_id uuid not null references public.profiles (id),
  idempotency_key uuid not null,
  account_name text not null check (char_length(btrim(account_name)) between 1 and 60),
  holder_name text not null,
  -- numeric accepts NaN and sorts it above every number, so ">= 0" alone is not enough.
  balance numeric(19, 2) not null check (balance >= 0 and balance <> 'NaN'),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'active' check (status in ('active', 'frozen', 'closed')),
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  idempotency_key uuid not null,
  initiated_by uuid not null references public.profiles (id),
  source_account_id uuid not null references public.accounts (id),
  destination_account_id uuid not null references public.accounts (id),
  -- Copied in so each side can display the other without reading the other's account row.
  from_account_number text not null,
  to_account_number text not null,
  amount numeric(19, 2) not null check (amount > 0 and amount <> 'NaN'),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'completed' check (status = 'completed'),
  description text check (char_length(description) <= 140),
  created_at timestamptz not null default now(),
  unique (initiated_by, idempotency_key),
  check (source_account_id <> destination_account_id)
);
create index on public.transfers (source_account_id);
create index on public.transfers (destination_account_id);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  -- History order. now() is transaction start and can misorder rows after a lock wait.
  seq bigint generated always as identity,
  transfer_id uuid references public.transfers (id),
  account_id uuid not null references public.accounts (id),
  entry_type text not null check (entry_type in ('CREDIT', 'DEBIT')),
  amount numeric(19, 2) not null check (amount > 0 and amount <> 'NaN'),
  currency text not null default 'INR' check (currency = 'INR'),
  created_at timestamptz not null default now(),
  unique (transfer_id, entry_type),
  -- A row without a transfer is an opening deposit.
  check (transfer_id is not null or entry_type = 'CREDIT')
);
create unique index on public.ledger_entries (account_id) where transfer_id is null;
create index on public.ledger_entries (account_id, seq desc);

-- Privileges and RLS ---------------------------------------------------------

-- Supabase grants everything on new public tables by default; column grants mean
-- nothing until that is revoked.
revoke all on public.profiles, public.accounts, public.transfers, public.ledger_entries
  from anon, authenticated;

grant select (id, full_name, email, created_at) on public.profiles to authenticated;
grant select (id, account_number, user_id, account_name, holder_name, balance, currency, status, created_at)
  on public.accounts to authenticated;
grant select (id, reference, source_account_id, destination_account_id, from_account_number,
  to_account_number, amount, currency, status, description, created_at)
  on public.transfers to authenticated;
grant select (id, seq, transfer_id, account_id, entry_type, amount, currency, created_at)
  on public.ledger_entries to authenticated;

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.transfers enable row level security;
alter table public.ledger_entries enable row level security;

create policy "read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "read own accounts" on public.accounts for select to authenticated
  using (user_id = (select auth.uid()));

create policy "read transfers touching own accounts" on public.transfers for select to authenticated
  using (
    source_account_id in (select id from public.accounts where user_id = (select auth.uid()))
    or destination_account_id in (select id from public.accounts where user_id = (select auth.uid()))
  );

create policy "read own ledger entries" on public.ledger_entries for select to authenticated
  using (account_id in (select id from public.accounts where user_id = (select auth.uid())));

-- Read models. Money leaves as text: PostgREST would otherwise send a JSON number,
-- which JavaScript parses as a float. security_invoker keeps RLS in force.

create view public.account_list with (security_invoker = true) as
  select id, account_number, account_name, holder_name, balance::text as balance, status, created_at
  from public.accounts;

create view public.account_total with (security_invoker = true) as
  select coalesce(sum(balance), 0)::numeric(19, 2)::text as total from public.accounts;

create view public.history with (security_invoker = true) as
  select e.id, e.seq, e.account_id, a.account_name, a.account_number, e.entry_type,
         e.amount::text as amount, e.created_at, t.reference, t.description, t.status,
         t.from_account_number, t.to_account_number
  from public.ledger_entries e
  join public.accounts a on a.id = e.account_id
  left join public.transfers t on t.id = e.transfer_id;

revoke all on public.account_list, public.account_total, public.history from anon, authenticated;
grant select on public.account_list, public.account_total, public.history to authenticated;

-- Profile creation -----------------------------------------------------------

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Never let odd signup metadata abort registration.
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'full_name'), 100)), ''), 'User'),
    coalesce(new.email, '')
  );
  return new;
end $$;

revoke all on function private.handle_new_user() from public;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Money functions ------------------------------------------------------------
-- Expected failures are raised as P0001 with a stable code as the message.

create function private.parse_amount(p_text text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  if p_text is null or p_text !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
    raise exception 'INVALID_AMOUNT';
  end if;
  v := p_text::numeric;
  if v > 10000000 then raise exception 'AMOUNT_TOO_LARGE'; end if;
  return v;
end $$;

create function private.new_account_number() returns text
language plpgsql volatile set search_path = '' as $$
declare v text;
begin
  loop
    -- 56 random bits reduced to 12 digits.
    v := lpad(((('x' || encode(extensions.gen_random_bytes(7), 'hex'))::bit(56)::bigint)
              % 1000000000000)::text, 12, '0');
    exit when not exists (select 1 from public.accounts where account_number = v);
  end loop;
  return v;
end $$;

create function private.mask_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select string_agg(left(word, 1) || '***', ' ')
  from regexp_split_to_table(btrim(p_name), '\s+') as word
$$;

revoke all on function private.parse_amount(text), private.new_account_number(), private.mask_name(text) from public;

create function public.create_account(p_name text, p_opening text, p_key uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(p_name);
  v_opening numeric;
  v_existing record;
  v_id uuid;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED'; end if;
  if p_key is null then raise exception 'INVALID_REQUEST'; end if;
  if v_name is null or char_length(v_name) not between 1 and 60 then
    raise exception 'INVALID_ACCOUNT_NAME';
  end if;
  v_opening := private.parse_amount(p_opening);

  -- One lock per user serialises both replays of a key and the account cap.
  -- It must be its own statement: the lookup below needs a snapshot taken after the wait.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text || ':accounts', 0));

  select a.id, a.account_name,
         coalesce((select e.amount from public.ledger_entries e
                   where e.account_id = a.id and e.transfer_id is null), 0) as opening
    into v_existing
    from public.accounts a
    where a.user_id = v_uid and a.idempotency_key = p_key;
  if found then
    if v_existing.account_name is distinct from v_name or v_existing.opening <> v_opening then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return v_existing.id;
  end if;

  if (select count(*) from public.accounts where user_id = v_uid) >= 10 then
    raise exception 'ACCOUNT_LIMIT';
  end if;

  insert into public.accounts (account_number, user_id, idempotency_key, account_name, holder_name, balance)
  select private.new_account_number(), v_uid, p_key, v_name, p.full_name, v_opening
  from public.profiles p where p.id = v_uid
  returning id into v_id;
  if v_id is null then raise exception 'UNAUTHENTICATED'; end if;

  if v_opening > 0 then
    insert into public.ledger_entries (account_id, entry_type, amount) values (v_id, 'CREDIT', v_opening);
  end if;
  return v_id;
end $$;

create function public.preview_recipient(p_account_number text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_name text;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
  select private.mask_name(holder_name) into v_name
  from public.accounts where account_number = p_account_number and status = 'active';
  if not found then raise exception 'RECIPIENT_NOT_FOUND'; end if;
  return v_name;
end $$;

create function public.transfer_funds(
  p_source_id uuid, p_recipient_number text, p_amount text, p_description text, p_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_amount numeric;
  v_note text := nullif(btrim(p_description), '');
  v_existing public.transfers%rowtype;
  v_dest_id uuid;
  v_source public.accounts%rowtype;
  v_dest public.accounts%rowtype;
  v_transfer public.transfers%rowtype;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED'; end if;
  if p_key is null or p_source_id is null or p_recipient_number is null then
    raise exception 'INVALID_REQUEST';
  end if;
  v_amount := private.parse_amount(p_amount);
  if v_amount = 0 then raise exception 'INVALID_AMOUNT'; end if;
  if char_length(v_note) > 140 then raise exception 'INVALID_NOTE'; end if;

  -- Requests with the same key run one after the other. Separate statement on purpose:
  -- the lookup below must take its snapshot after the wait, to see the other commit.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text || ':' || p_key::text, 0));

  -- Replay check comes before every other check, so a retry of a transfer that
  -- succeeded is never told it failed.
  select * into v_existing from public.transfers
  where initiated_by = v_uid and idempotency_key = p_key;
  if found then
    if v_existing.source_account_id is distinct from p_source_id
       or v_existing.to_account_number is distinct from p_recipient_number
       or v_existing.amount is distinct from v_amount
       or v_existing.description is distinct from v_note then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return jsonb_build_object('reference', v_existing.reference,
      'amount', v_existing.amount::text, 'created_at', v_existing.created_at);
  end if;

  if (select count(*) from public.transfers
      where initiated_by = v_uid and created_at > now() - interval '1 day') >= 200 then
    raise exception 'TRANSFER_LIMIT';
  end if;

  -- Ownership never changes, so it is checked before locking: otherwise anyone
  -- could hold locks on someone else's account row.
  if not exists (select 1 from public.accounts where id = p_source_id and user_id = v_uid) then
    raise exception 'SOURCE_NOT_FOUND';
  end if;

  select id into v_dest_id from public.accounts where account_number = p_recipient_number;
  if not found then raise exception 'RECIPIENT_NOT_FOUND'; end if;
  if v_dest_id = p_source_id then raise exception 'SAME_ACCOUNT'; end if;

  -- Lock both rows in id order, so A->B and B->A cannot deadlock.
  perform 1 from public.accounts where id in (p_source_id, v_dest_id) order by id for update;

  -- Read balance and status only now that the locks are held.
  select * into v_source from public.accounts where id = p_source_id;
  select * into v_dest from public.accounts where id = v_dest_id;
  if v_source.status <> 'active' then raise exception 'SOURCE_INACTIVE'; end if;
  if v_dest.status <> 'active' then raise exception 'RECIPIENT_INACTIVE'; end if;
  if v_source.currency <> 'INR' or v_dest.currency <> 'INR' then raise exception 'CURRENCY_MISMATCH'; end if;
  if v_source.balance < v_amount then raise exception 'INSUFFICIENT_FUNDS'; end if;

  update public.accounts set balance = balance - v_amount where id = v_source.id;
  update public.accounts set balance = balance + v_amount where id = v_dest.id;

  insert into public.transfers (reference, idempotency_key, initiated_by, source_account_id,
    destination_account_id, from_account_number, to_account_number, amount, description)
  values ('TRF-' || upper(encode(extensions.gen_random_bytes(8), 'hex')), p_key, v_uid,
    v_source.id, v_dest.id, v_source.account_number, v_dest.account_number, v_amount, v_note)
  returning * into v_transfer;

  insert into public.ledger_entries (transfer_id, account_id, entry_type, amount) values
    (v_transfer.id, v_source.id, 'DEBIT', v_amount),
    (v_transfer.id, v_dest.id, 'CREDIT', v_amount);

  return jsonb_build_object('reference', v_transfer.reference,
    'amount', v_transfer.amount::text, 'created_at', v_transfer.created_at);
end $$;

revoke all on function public.create_account(text, text, uuid),
  public.preview_recipient(text),
  public.transfer_funds(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.create_account(text, text, uuid),
  public.preview_recipient(text),
  public.transfer_funds(uuid, text, text, text, uuid) to authenticated;
