-- Proof for migration 20261231000015 (expected supplier bill: prices + invoices).
-- Runs inside a transaction that is ROLLED BACK — nothing is left behind.
-- Paste into the Supabase SQL editor. First row must be SUMMARY … true.

begin;

create temp table pr (check_name text, pass boolean, detail text) on commit drop;
grant all on pr to authenticated;

do $$
declare
  a uuid := gen_random_uuid();   -- Havenwear owner
  t uuid := gen_random_uuid();   -- T-shirt supplier
  d uuid := gen_random_uuid();   -- DTF supplier
  x uuid := gen_random_uuid();   -- outsider
  ws uuid; bat uuid; run uuid; n bigint; ok boolean;
  as_user text := 'set local role authenticated';
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a'||a||'@test.invalid','authenticated','authenticated'), (t, 't'||t||'@test.invalid','authenticated','authenticated'),
    (d, 'd'||d||'@test.invalid','authenticated','authenticated'), (x, 'x'||x||'@test.invalid','authenticated','authenticated');
  insert into public.workspaces (name) values ('Bill test') returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, a, 'owner'), (ws, t, 'tshirt_supplier'), (ws, d, 'dtf_supplier');
  insert into public.batches (workspace_id, ref, batch_date) values (ws, 'BILL-1', '2026-12-31') returning id into bat;
  insert into public.production_runs (workspace_id, batch_id, batch_ref, batch_date) values (ws, bat, 'BILL-1', '2026-12-31') returning id into run;

  ------------------------------------------------------------ owner can set prices and invoices
  execute as_user;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.supplier_prices (workspace_id, key, price_pkr) values (ws, 'denim:coal-black', 1100), (ws, 'denim_print', 250);
  update public.supplier_prices set price_pkr = 1150 where workspace_id = ws and key = 'denim:coal-black';
  select count(*) into n from public.supplier_prices where workspace_id = ws and price_pkr in (1150, 250);
  insert into pr values ('owner sets and changes prices', n = 2, n::text);
  insert into public.production_bills (run_id, workspace_id, garment_invoice_pkr, denim_invoice_pkr) values (run, ws, 50000, 12000);
  update public.production_bills set print_invoice_pkr = 3000 where run_id = run;
  select count(*) into n from public.production_bills where run_id = run and print_invoice_pkr = 3000;
  insert into pr values ('owner enters invoices for a production batch', n = 1, n::text);
  begin
    insert into public.supplier_prices (workspace_id, key, price_pkr) values (ws, 'denim:sand-wash', -5); ok := false;
  exception when check_violation then ok := true; end;
  insert into pr values ('negative price rejected', ok, '');
  begin
    insert into public.supplier_prices (workspace_id, key, price_pkr) values (ws, 'Bad Key!', 5); ok := false;
  exception when check_violation then ok := true; end;
  insert into pr values ('malformed price key rejected', ok, '');
  execute 'reset role';

  ------------------------------------------------------------ suppliers and outsiders see and change nothing
  execute as_user;
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  select count(*) into n from public.production_runs where id = run;
  insert into pr values ('T-shirt supplier still sees the production batch', n = 1, n::text);
  select count(*) into n from public.production_bills;
  insert into pr values ('T-shirt supplier cannot read invoices', n = 0, n::text);
  select count(*) into n from public.supplier_prices;
  insert into pr values ('T-shirt supplier cannot read prices', n = 0, n::text);
  begin
    insert into public.production_bills (run_id, workspace_id, garment_invoice_pkr) values (run, ws, 1); ok := false;
  exception when others then ok := true; end;
  insert into pr values ('T-shirt supplier cannot write invoices', ok, '');
  update public.supplier_prices set price_pkr = 1 where workspace_id = ws;
  execute 'reset role';
  select count(*) into n from public.supplier_prices where workspace_id = ws and price_pkr = 1;
  insert into pr values ('T-shirt supplier cannot change prices', n = 0, n::text);

  execute as_user;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  select count(*) into n from public.production_bills;
  insert into pr values ('DTF supplier cannot read invoices', n = 0, n::text);
  select count(*) into n from public.supplier_prices;
  insert into pr values ('DTF supplier cannot read prices', n = 0, n::text);
  execute 'reset role';

  execute as_user;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from public.production_bills;
  insert into pr values ('outsider cannot read invoices', n = 0, n::text);
  execute 'reset role';

  ------------------------------------------------------------ deleting the batch cleans up its invoice
  delete from public.batches where id = bat;
  select count(*) into n from public.production_bills where run_id = run;
  insert into pr values ('deleting the batch removes its invoice row', n = 0, n::text);
end $$;

insert into pr select 'RLS on ' || c.relname, c.relrowsecurity, '' from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
where ns.nspname = 'public' and c.relkind = 'r';

select 'SUMMARY' as check_name, bool_and(pass) as pass, count(*) filter (where pass) || ' passed, ' || count(*) filter (where not pass) || ' failed' as detail from pr
union all
(select check_name, pass, detail from pr order by pass, check_name);

rollback;
