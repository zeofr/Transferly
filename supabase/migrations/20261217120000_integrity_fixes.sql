-- Keeps profiles.email in sync and unique, makes account names unique per user,
-- and closes a race in the daily transfer limit.
-- All or nothing: if existing rows break a unique index, none of this is applied.
begin;

update public.profiles p set email = coalesce(u.email, '')
from auth.users u
where u.id = p.id and p.email is distinct from coalesce(u.email, '');

-- Users without an email (phone or anonymous sign-in) are stored as ''.
create unique index profiles_email_key on public.profiles (lower(email)) where email <> '';

create function private.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end $$;

revoke all on function private.handle_user_email_change() from public;

create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

create unique index accounts_user_name_key on public.accounts (user_id, lower(btrim(account_name)));

create or replace function public.create_account(p_name text, p_opening text, p_key uuid) returns uuid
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

  -- After the replay check, so a retry still gets its own account back.
  if exists (select 1 from public.accounts
             where user_id = v_uid and lower(btrim(account_name)) = lower(v_name)) then
    raise exception 'DUPLICATE_ACCOUNT_NAME';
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

commit;
