-- Rate-limits the recipient lookup and lets a sender safely abandon an unconfirmed transfer.
-- Apply after 20261217120000_integrity_fixes.sql. All or nothing.
begin;

create table private.recipient_lookups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  lookups integer not null
);

-- shortcut: rows are never pruned (one per abandoned transfer, which is rare), add a cleanup job if it grows.
create table private.cancelled_transfer_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  key uuid not null,
  primary key (user_id, key)
);

alter table private.recipient_lookups enable row level security;
alter table private.cancelled_transfer_keys enable row level security;
revoke all on private.recipient_lookups, private.cancelled_transfer_keys from public, anon, authenticated;

-- An unknown number returns null instead of raising: an exception would roll back the
-- counter, and wrong guesses are exactly what has to be counted.
create or replace function public.preview_recipient(p_account_number text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_lookups integer;
  v_name text;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED'; end if;

  insert into private.recipient_lookups as l (user_id, window_start, lookups)
  values (v_uid, now(), 1)
  on conflict (user_id) do update set
    window_start = case when l.window_start <= now() - interval '1 hour' then now() else l.window_start end,
    lookups = case when l.window_start <= now() - interval '1 hour' then 1 else l.lookups + 1 end
  returning l.lookups into v_lookups;
  if v_lookups > 60 then raise exception 'LOOKUP_LIMIT'; end if;

  select private.mask_name(holder_name) into v_name
  from public.accounts where account_number = p_account_number and status = 'active';
  return v_name;
end $$;

-- Returns the reference if the transfer already happened. Otherwise cancels the key and returns null.
-- It takes the same lock as transfer_funds, so a request that is mid-flight finishes first.
create function public.abandon_transfer(p_key uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_reference text;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED'; end if;
  if p_key is null then raise exception 'INVALID_REQUEST'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text || ':transfers', 0));

  select reference into v_reference from public.transfers
  where initiated_by = v_uid and idempotency_key = p_key;
  if found then return v_reference; end if;

  insert into private.cancelled_transfer_keys (user_id, key) values (v_uid, p_key)
  on conflict do nothing;
  return null;
end $$;

revoke all on function public.abandon_transfer(uuid) from public, anon;
grant execute on function public.abandon_transfer(uuid) to authenticated;

create or replace function public.transfer_funds(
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

  -- One lock per user serialises both replays of a key and the daily limit count.
  -- Separate statement on purpose: the queries below must take their snapshot after the wait.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text || ':transfers', 0));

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

  -- The sender gave up on this key. A request for it that arrives late must not move money.
  if exists (select 1 from private.cancelled_transfer_keys where user_id = v_uid and key = p_key) then
    raise exception 'TRANSFER_CANCELLED';
  end if;

  if (select count(*) from public.transfers
      where initiated_by = v_uid and created_at > now() - interval '1 day') >= 200 then
    raise exception 'TRANSFER_LIMIT';
  end if;

  -- Ownership never changes, so it is checked before locking: otherwise anyone
  -- could hold locks on someone else's account row.
  select * into v_source from public.accounts where id = p_source_id and user_id = v_uid;
  if not found then raise exception 'SOURCE_NOT_FOUND'; end if;

  -- Early answers, before the recipient is resolved. Otherwise a transfer that is bound to fail
  -- would tell the caller whether an account number exists, with no rate limit.
  -- Both are checked again below, under the row locks, which is the check that counts.
  if v_source.status <> 'active' then raise exception 'SOURCE_INACTIVE'; end if;
  if v_source.balance < v_amount then raise exception 'INSUFFICIENT_FUNDS'; end if;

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

commit;
