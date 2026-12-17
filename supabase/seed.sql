-- Optional demo data. Register in the app first, then run this once (SQL editor or psql).
-- It gives the oldest profile two simulated accounts. Running it again changes nothing.
-- No users, emails or passwords are created here.
do $$
declare
  uid uuid := (select id from public.profiles order by created_at limit 1);
begin
  if uid is null then
    raise exception 'Register a user in the app first.';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid)::text, true);
  perform public.create_account('Demo savings', '150000.00', '00000000-0000-4000-8000-000000000001');
  perform public.create_account('Demo travel', '25000.00', '00000000-0000-4000-8000-000000000002');
end $$;
