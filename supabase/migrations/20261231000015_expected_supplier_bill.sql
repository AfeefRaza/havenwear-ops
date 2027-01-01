-- Expected supplier bill per production batch: editable prices + the actual invoice amounts.
--
-- Additive only: two new Havenwear-only tables. Nothing existing is changed. Suppliers can read production
-- batches, so prices and invoices live in their own tables, readable by internal roles only
-- (private.my_workspace_ids()), exactly like batch costs.

-- Prices the app has no other source for (garment costs keep coming from categories and keyword rules):
--   denim:<wash id>   denim supplier price per pair, e.g. denim:coal-black
--   denim_print       printing charge per graphic denim piece
-- A missing row or null price = not set: the bill flags it instead of assuming one.
create table if not exists public.supplier_prices (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9:_-]{1,40}$'),
  price_pkr numeric(10, 2) check (price_pkr is null or (price_pkr >= 0 and price_pkr <= 1000000)),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

-- The actual invoices received for a production batch, to compare with the expected bill.
create table if not exists public.production_bills (
  run_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  garment_invoice_pkr numeric(12, 2) check (garment_invoice_pkr is null or garment_invoice_pkr between 0 and 100000000),
  denim_invoice_pkr numeric(12, 2) check (denim_invoice_pkr is null or denim_invoice_pkr between 0 and 100000000),
  print_invoice_pkr numeric(12, 2) check (print_invoice_pkr is null or print_invoice_pkr between 0 and 100000000),
  updated_at timestamptz not null default now(),
  foreign key (run_id, workspace_id) references public.production_runs (id, workspace_id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['supplier_prices', 'production_bills'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (workspace_id in (select private.my_workspace_ids()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated
                      with check (workspace_id in (select private.my_workspace_ids()))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated
                      using (workspace_id in (select private.my_workspace_ids()))
                      with check (workspace_id in (select private.my_workspace_ids()))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated
                      using (workspace_id in (select private.my_workspace_ids()))', t || '_delete', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
end $$;
