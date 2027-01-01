-- ROLLBACK for migration 20261231000015 (expected supplier bill).
-- Only needed to remove the feature from the DATABASE as well as the code; the previous app version works
-- fine with these tables present, so normally you only revert the code.
-- ⚠ Permanently deletes the saved denim / printing prices and the entered invoice amounts.
begin;
drop table if exists public.production_bills;
drop table if exists public.supplier_prices;
commit;
