-- Targeted Finance payment integrity upgrade for Homi Production.
-- REVIEW ONLY: this file has not been executed. Do not run until reviewed and
-- validated in a disposable/development Supabase project.
-- Execute as one script with stop-on-error enabled; in-transaction assertions
-- must pass before COMMIT. An operator must independently
-- confirm the selected project ref in the dashboard/CLI; PostgreSQL's database
-- name is not a unique project identifier.
--
-- Target confirmed at authoring: fftzeorgratpytjdntiw (project Homi).
-- The CLI migration ledger is absent/unpopulated although Finance objects
-- exist. This deliberately does not insert/update/delete migration ledger rows.
-- Verify the target ref in the CLI/dashboard immediately before any execution.
-- This is a payment-focused compatibility upgrade, not a replay of 00014/15.

BEGIN;

-- Refuse to run against a different shape, ambiguous function overloads, or
-- data that would make new keys/FKs unsafe. No data is repaired or discarded.
DO $preflight$
DECLARE
  v_old_count integer;
  v_new_count integer;
  v_bad bigint;
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'Unexpected database name; expected Supabase postgres';
  END IF;
  IF to_regclass('public.finance_payments') IS NULL
     OR to_regclass('public.finance_expenses') IS NULL
     OR to_regclass('public.finance_utility_bills') IS NULL
     OR to_regclass('public.finance_expense_allocations') IS NULL
     OR to_regclass('public.finance_utility_bill_participants') IS NULL
     OR to_regclass('public.finance_utility_bill_allocations') IS NULL
     OR to_regclass('public.household_members') IS NULL THEN
    RAISE EXCEPTION 'Required Finance/household baseline tables are missing';
  END IF;
  IF to_regprocedure('public.is_finance_household_member(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Required household authorization function is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='idempotency_key' AND data_type='uuid') THEN
    RAISE EXCEPTION 'finance_payments.idempotency_key uuid is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname='public' AND c.relname='finance_payments' AND a.attname='idempotency_key' AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid) LIKE 'gen_random_uuid%') THEN
    RAISE EXCEPTION 'finance_payments.idempotency_key must be NOT NULL with gen_random_uuid() default';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='payer_user_id') THEN
    RAISE EXCEPTION 'finance_payments.payer_user_id is required';
  END IF;

  SELECT count(*) INTO v_old_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='record_finance_payment'
      AND p.proargtypes = '25 2950 23 1082 2950 25 25'::oidvector;
  SELECT count(*) INTO v_new_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='record_finance_payment'
      AND p.proargtypes = '25 2950 23 1082 2950 25 25 2950'::oidvector;
  IF v_old_count <> 1 OR v_new_count <> 0 THEN
    RAISE EXCEPTION 'Expected exactly the known 7-argument payment RPC and no 8-argument overload; got old %, new %', v_old_count, v_new_count;
  END IF;

  SELECT count(*) INTO v_bad FROM (
    SELECT household_id,idempotency_key FROM public.finance_payments
    GROUP BY household_id,idempotency_key HAVING count(*) > 1
  ) d;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Duplicate household/idempotency keys block unique index: % groups',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_payments p
    LEFT JOIN public.finance_expenses e ON e.id=p.expense_id AND e.household_id=p.household_id
    WHERE p.obligation_type='expense' AND e.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Expense payment parent/household mismatches block FK: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_payments p
    LEFT JOIN public.finance_utility_bills b ON b.id=p.bill_id AND b.household_id=p.household_id
    WHERE p.obligation_type='utility_bill' AND b.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bill payment parent/household mismatches block FK: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_utility_bill_participants p
    LEFT JOIN public.finance_utility_bills b ON b.id=p.bill_id AND b.household_id=p.household_id WHERE b.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bill participant parent/household mismatches block FK: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_utility_bill_allocations a
    LEFT JOIN public.finance_utility_bills b ON b.id=a.bill_id AND b.household_id=a.household_id WHERE b.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bill allocation parent/household mismatches block FK: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_expenses e
    WHERE e.total_sen < (SELECT coalesce(sum(p.amount_sen),0) FROM public.finance_payments p WHERE p.expense_id=e.id AND p.household_id=e.household_id);
  IF v_bad > 0 THEN RAISE EXCEPTION 'Expenses already below payment totals require manual review: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_utility_bills b
    WHERE b.total_sen < (SELECT coalesce(sum(p.amount_sen),0) FROM public.finance_payments p WHERE p.bill_id=b.id AND p.household_id=b.household_id);
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bills already below payment totals require manual review: % rows',v_bad; END IF;
END
$preflight$;

-- 00014 field prerequisites: existing historical payer is unknown, therefore
-- nullable and never inferred. The other three columns preserve form inputs.
ALTER TABLE public.finance_expenses
  ADD COLUMN IF NOT EXISTS paid_by_user_id uuid REFERENCES public.profiles(id);
ALTER TABLE public.finance_utility_bill_participants
  ADD COLUMN IF NOT EXISTS allocation_input jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.finance_expense_allocations
  ADD COLUMN IF NOT EXISTS allocation_input jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.finance_utility_bill_allocations
  ADD COLUMN IF NOT EXISTS allocation_input jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Allow different legitimate split payments. Retry uniqueness is scoped to a
-- household and a caller-supplied stable key; no existing payment is deleted.
DO $drop_semantic_unique$
DECLARE r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint
    WHERE conrelid='public.finance_payments'::regclass AND contype='u'
      AND pg_get_constraintdef(oid)='UNIQUE (household_id, obligation_type, expense_id, bill_id, payer_user_id, amount_sen, payment_date)'
  LOOP
    EXECUTE format('ALTER TABLE public.finance_payments DROP CONSTRAINT %I',r.conname);
  END LOOP;
END
$drop_semantic_unique$;
CREATE UNIQUE INDEX IF NOT EXISTS finance_payments_household_idempotency_key_uidx
  ON public.finance_payments(household_id,idempotency_key);

-- Composite FKs prevent cross-household history. Existing data is checked by
-- preflight, and these constraints do not cascade-delete payment records.
DO $foreign_keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass AND conname='finance_payment_expense_household_fk') THEN
    ALTER TABLE public.finance_payments ADD CONSTRAINT finance_payment_expense_household_fk
      FOREIGN KEY(expense_id,household_id) REFERENCES public.finance_expenses(id,household_id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass AND conname='finance_payment_bill_household_fk') THEN
    ALTER TABLE public.finance_payments ADD CONSTRAINT finance_payment_bill_household_fk
      FOREIGN KEY(bill_id,household_id) REFERENCES public.finance_utility_bills(id,household_id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_utility_bill_participants'::regclass AND conname='finance_bill_participant_household_fk') THEN
    ALTER TABLE public.finance_utility_bill_participants ADD CONSTRAINT finance_bill_participant_household_fk
      FOREIGN KEY(bill_id,household_id) REFERENCES public.finance_utility_bills(id,household_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_utility_bill_allocations'::regclass AND conname='finance_bill_allocation_household_fk') THEN
    ALTER TABLE public.finance_utility_bill_allocations ADD CONSTRAINT finance_bill_allocation_household_fk
      FOREIGN KEY(bill_id,household_id) REFERENCES public.finance_utility_bills(id,household_id) ON DELETE CASCADE;
  END IF;
END
$foreign_keys$;

-- Keep membership enforcement at the database boundary. Historical rows are
-- not rewritten; future identity changes must reference current members.
CREATE OR REPLACE FUNCTION public.finance_require_member_for_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME='finance_expenses' THEN
    IF NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.created_by) THEN RAISE EXCEPTION 'FINANCE_CREATOR_NOT_MEMBER' USING errcode='23503'; END IF;
    IF NEW.paid_by_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.paid_by_user_id) THEN RAISE EXCEPTION 'FINANCE_PAYER_NOT_MEMBER' USING errcode='23503'; END IF;
  ELSIF TG_TABLE_NAME='finance_utility_bills' THEN
    IF NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.created_by)
       OR NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.paid_by_user_id) THEN RAISE EXCEPTION 'FINANCE_BILL_IDENTITY_NOT_MEMBER' USING errcode='23503'; END IF;
  ELSIF TG_TABLE_NAME='finance_payments' THEN
    IF NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.payer_user_id)
       OR (NEW.recipient_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.recipient_user_id)) THEN RAISE EXCEPTION 'FINANCE_PAYMENT_IDENTITY_NOT_MEMBER' USING errcode='23503'; END IF;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM public.household_members WHERE household_id=NEW.household_id AND user_id=NEW.user_id) THEN RAISE EXCEPTION 'FINANCE_PARTICIPANT_NOT_MEMBER' USING errcode='23503'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_require_member_for_row() FROM PUBLIC,anon,authenticated;

DO $member_triggers$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_payments'::regclass AND tgname='finance_payment_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_payment_member_guard BEFORE INSERT OR UPDATE OF household_id,payer_user_id,recipient_user_id ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_expenses'::regclass AND tgname='finance_expense_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_expense_member_guard BEFORE INSERT OR UPDATE OF household_id,created_by,paid_by_user_id ON public.finance_expenses FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_utility_bills'::regclass AND tgname='finance_bill_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_bill_member_guard BEFORE INSERT OR UPDATE OF household_id,created_by,paid_by_user_id ON public.finance_utility_bills FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_expense_allocations'::regclass AND tgname='finance_expense_allocation_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_expense_allocation_member_guard BEFORE INSERT OR UPDATE OF household_id,user_id ON public.finance_expense_allocations FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_utility_bill_participants'::regclass AND tgname='finance_bill_participant_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_bill_participant_member_guard BEFORE INSERT OR UPDATE OF household_id,user_id ON public.finance_utility_bill_participants FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_utility_bill_allocations'::regclass AND tgname='finance_bill_allocation_member_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_bill_allocation_member_guard BEFORE INSERT OR UPDATE OF household_id,user_id ON public.finance_utility_bill_allocations FOR EACH ROW EXECUTE FUNCTION public.finance_require_member_for_row();
  END IF;
END
$member_triggers$;

CREATE OR REPLACE FUNCTION public.finance_guard_paid_obligation_total()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE v_paid bigint;
BEGIN
  IF NEW.total_sen < OLD.total_sen THEN
    IF TG_TABLE_NAME='finance_expenses' THEN
      SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=OLD.household_id AND expense_id=OLD.id;
    ELSE
      SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=OLD.household_id AND bill_id=OLD.id;
    END IF;
    IF NEW.total_sen < v_paid THEN RAISE EXCEPTION 'FINANCE_TOTAL_BELOW_RECORDED_PAYMENTS' USING errcode='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_guard_paid_obligation_total() FROM PUBLIC,anon,authenticated;
DO $total_triggers$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_expenses'::regclass AND tgname='finance_expense_paid_total_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_expense_paid_total_guard BEFORE UPDATE OF total_sen ON public.finance_expenses FOR EACH ROW EXECUTE FUNCTION public.finance_guard_paid_obligation_total();
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_utility_bills'::regclass AND tgname='finance_bill_paid_total_guard' AND NOT tgisinternal) THEN
    CREATE TRIGGER finance_bill_paid_total_guard BEFORE UPDATE OF total_sen ON public.finance_utility_bills FOR EACH ROW EXECUTE FUNCTION public.finance_guard_paid_obligation_total();
  END IF;
END
$total_triggers$;

-- Authorize only the RPC path for mutations; preserve authenticated SELECT RLS.
GRANT EXECUTE ON FUNCTION public.is_finance_household_member(uuid) TO authenticated;
DROP POLICY IF EXISTS finance_payments_insert ON public.finance_payments;
DROP POLICY IF EXISTS finance_payments_update ON public.finance_payments;
DROP POLICY IF EXISTS finance_payments_delete ON public.finance_payments;
REVOKE INSERT,UPDATE,DELETE ON public.finance_payments FROM anon,authenticated;

DROP FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text);
CREATE FUNCTION public.record_finance_payment(
  p_obligation_type text,p_obligation_id uuid,p_amount_sen integer,p_payment_date date,
  p_payer_user_id uuid,p_method text DEFAULT NULL,p_note text DEFAULT NULL,
  p_idempotency_key uuid DEFAULT gen_random_uuid()
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE v_household uuid; v_total bigint; v_paid bigint; v_id uuid; v_existing public.finance_payments%rowtype;
BEGIN
  IF p_amount_sen IS NULL OR p_amount_sen<=0 OR p_payment_date IS NULL OR p_idempotency_key IS NULL THEN RAISE EXCEPTION 'FINANCE_INVALID_PAYMENT' USING errcode='22023'; END IF;
  IF p_obligation_type='expense' THEN
    SELECT household_id,total_sen INTO v_household,v_total FROM public.finance_expenses WHERE id=p_obligation_id FOR UPDATE;
  ELSIF p_obligation_type='utility_bill' THEN
    SELECT household_id,total_sen INTO v_household,v_total FROM public.finance_utility_bills WHERE id=p_obligation_id FOR UPDATE;
  ELSE RAISE EXCEPTION 'FINANCE_INVALID_TYPE' USING errcode='22023'; END IF;
  IF v_household IS NULL THEN RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002'; END IF;
  IF NOT public.is_finance_household_member(v_household) OR p_payer_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501'; END IF;
  SELECT * INTO v_existing FROM public.finance_payments WHERE household_id=v_household AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_existing.obligation_type=p_obligation_type AND coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id AND v_existing.payer_user_id=p_payer_user_id AND v_existing.amount_sen=p_amount_sen AND v_existing.payment_date=p_payment_date AND v_existing.method IS NOT DISTINCT FROM p_method AND v_existing.note IS NOT DISTINCT FROM p_note THEN RETURN v_existing.id; END IF;
    RAISE EXCEPTION 'FINANCE_IDEMPOTENCY_KEY_REUSED' USING errcode='23505';
  END IF;
  SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=v_household AND obligation_type=p_obligation_type AND ((p_obligation_type='expense' AND expense_id=p_obligation_id) OR (p_obligation_type='utility_bill' AND bill_id=p_obligation_id));
  IF v_paid+p_amount_sen>v_total THEN RAISE EXCEPTION 'FINANCE_EXCEEDS_REMAINING' USING errcode='P0003'; END IF;
  INSERT INTO public.finance_payments(household_id,obligation_type,expense_id,bill_id,payer_user_id,amount_sen,payment_date,method,note,idempotency_key)
    VALUES(v_household,p_obligation_type,CASE WHEN p_obligation_type='expense' THEN p_obligation_id END,CASE WHEN p_obligation_type='utility_bill' THEN p_obligation_id END,p_payer_user_id,p_amount_sen,p_payment_date,p_method,p_note,p_idempotency_key)
    ON CONFLICT(household_id,idempotency_key) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT * INTO v_existing FROM public.finance_payments WHERE household_id=v_household AND idempotency_key=p_idempotency_key;
    IF v_existing.obligation_type=p_obligation_type AND coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id AND v_existing.payer_user_id=p_payer_user_id AND v_existing.amount_sen=p_amount_sen AND v_existing.payment_date=p_payment_date AND v_existing.method IS NOT DISTINCT FROM p_method AND v_existing.note IS NOT DISTINCT FROM p_note THEN RETURN v_existing.id; END IF;
    RAISE EXCEPTION 'FINANCE_IDEMPOTENCY_KEY_REUSED' USING errcode='23505';
  END IF;
  IF p_obligation_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=v_household AND bill_id=p_obligation_id;
    UPDATE public.finance_utility_bills SET status=CASE WHEN v_paid>=v_total THEN 'settled' WHEN v_paid>0 THEN 'partially_settled' ELSE 'pending' END,updated_at=now() WHERE id=p_obligation_id AND household_id=v_household;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) TO authenticated;

-- Install payment edit/delete procedures from 00015 without exposing direct
-- table writes. They lock the parent obligation before payment rows, enforce
-- remaining balance, and recalculate bill status in the same transaction.
CREATE OR REPLACE FUNCTION public.update_finance_payment(p_payment_id uuid,p_household_id uuid,p_amount_sen integer,p_payment_date date,p_method text,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE v_type text; v_obligation uuid; v_total bigint; v_paid bigint; v_locked uuid;
BEGIN
  IF p_amount_sen IS NULL OR p_amount_sen<=0 OR p_payment_date IS NULL THEN RAISE EXCEPTION 'FINANCE_INVALID_PAYMENT' USING errcode='22023'; END IF;
  IF NOT public.is_finance_household_member(p_household_id) THEN RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501'; END IF;
  SELECT obligation_type,coalesce(expense_id,bill_id) INTO v_type,v_obligation FROM public.finance_payments WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_obligation IS NULL THEN RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002'; END IF;
  IF v_type='utility_bill' THEN SELECT total_sen INTO v_total FROM public.finance_utility_bills WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  ELSE SELECT total_sen INTO v_total FROM public.finance_expenses WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE; END IF;
  IF v_total IS NULL THEN RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002'; END IF;
  SELECT id INTO v_locked FROM public.finance_payments WHERE id=p_payment_id AND household_id=p_household_id FOR UPDATE;
  IF v_locked IS NULL THEN RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002'; END IF;
  SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=p_household_id AND obligation_type=v_type AND ((v_type='expense' AND expense_id=v_obligation) OR (v_type='utility_bill' AND bill_id=v_obligation)) AND id<>p_payment_id;
  IF v_paid+p_amount_sen>v_total THEN RAISE EXCEPTION 'FINANCE_EXCEEDS_REMAINING' USING errcode='P0003'; END IF;
  UPDATE public.finance_payments SET amount_sen=p_amount_sen,payment_date=p_payment_date,method=p_method,note=p_note,updated_at=now() WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=p_household_id AND bill_id=v_obligation;
    UPDATE public.finance_utility_bills SET status=CASE WHEN v_paid>=v_total THEN 'settled' WHEN v_paid>0 THEN 'partially_settled' ELSE 'pending' END,updated_at=now() WHERE id=v_obligation AND household_id=p_household_id;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.delete_finance_payment(p_payment_id uuid,p_household_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE v_type text; v_obligation uuid; v_total bigint; v_paid bigint; v_locked uuid;
BEGIN
  IF NOT public.is_finance_household_member(p_household_id) THEN RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501'; END IF;
  SELECT obligation_type,coalesce(expense_id,bill_id) INTO v_type,v_obligation FROM public.finance_payments WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_obligation IS NULL THEN RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002'; END IF;
  IF v_type='utility_bill' THEN SELECT total_sen INTO v_total FROM public.finance_utility_bills WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  ELSE SELECT total_sen INTO v_total FROM public.finance_expenses WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE; END IF;
  IF v_total IS NULL THEN RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002'; END IF;
  SELECT id INTO v_locked FROM public.finance_payments WHERE id=p_payment_id AND household_id=p_household_id FOR UPDATE;
  IF v_locked IS NULL THEN RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002'; END IF;
  DELETE FROM public.finance_payments WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid FROM public.finance_payments WHERE household_id=p_household_id AND bill_id=v_obligation;
    UPDATE public.finance_utility_bills SET status=CASE WHEN v_paid>=v_total THEN 'settled' WHEN v_paid>0 THEN 'partially_settled' ELSE 'pending' END,updated_at=now() WHERE id=v_obligation AND household_id=p_household_id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.update_finance_payment(uuid,uuid,integer,date,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.delete_finance_payment(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_finance_payment(uuid,uuid,integer,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_finance_payment(uuid,uuid) TO authenticated;

-- Fail the transaction if the critical deployed shape/grants are not in place.
DO $assertions$
DECLARE v_rpc oid; v_old oid;
BEGIN
  v_rpc := to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid)');
  v_old := to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text)');
  IF v_rpc IS NULL OR v_old IS NOT NULL THEN RAISE EXCEPTION 'Payment RPC overload verification failed'; END IF;
  IF NOT (SELECT prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, public'] FROM pg_proc WHERE oid=v_rpc) THEN RAISE EXCEPTION 'Payment RPC security-definer/search_path verification failed'; END IF;
  IF NOT has_function_privilege('authenticated',v_rpc,'EXECUTE') OR has_function_privilege('anon',v_rpc,'EXECUTE') THEN RAISE EXCEPTION 'Payment RPC grants are incorrect'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relnamespace='public'::regnamespace AND c.relname='finance_payments_household_idempotency_key_uidx' AND i.indisunique AND i.indisvalid) THEN RAISE EXCEPTION 'Idempotency unique index verification failed'; END IF;
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass AND conname IN ('finance_payment_expense_household_fk','finance_payment_bill_household_fk') AND NOT convalidated) OR
     (SELECT count(*) FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass AND conname IN ('finance_payment_expense_household_fk','finance_payment_bill_household_fk')) <> 2 THEN RAISE EXCEPTION 'Payment household foreign-key verification failed'; END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='public.finance_payments'::regclass) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Payment RLS is not enabled'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='finance_payments' AND cmd='SELECT' AND roles @> ARRAY['authenticated']::name[]) THEN RAISE EXCEPTION 'Authenticated payment SELECT policy missing'; END IF;
  IF has_table_privilege('authenticated','public.finance_payments','INSERT') OR has_table_privilege('authenticated','public.finance_payments','UPDATE') OR has_table_privilege('authenticated','public.finance_payments','DELETE') THEN RAISE EXCEPTION 'Direct authenticated payment mutation privilege remains'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_payments'::regclass AND tgname='finance_payment_member_guard' AND tgenabled='O' AND NOT tgisinternal)
     OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_expenses'::regclass AND tgname='finance_expense_paid_total_guard' AND tgenabled='O' AND NOT tgisinternal)
     OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_utility_bills'::regclass AND tgname='finance_bill_paid_total_guard' AND tgenabled='O' AND NOT tgisinternal) THEN RAISE EXCEPTION 'Payment/member/total guard trigger verification failed'; END IF;
  IF to_regprocedure('public.update_finance_payment(uuid,uuid,integer,date,text,text)') IS NULL OR to_regprocedure('public.delete_finance_payment(uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'Payment edit/delete RPC verification failed'; END IF;
  IF NOT has_function_privilege('authenticated','public.update_finance_payment(uuid,uuid,integer,date,text,text)','EXECUTE') OR NOT has_function_privilege('authenticated','public.delete_finance_payment(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.update_finance_payment(uuid,uuid,integer,date,text,text)','EXECUTE') OR has_function_privilege('anon','public.delete_finance_payment(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Payment edit/delete RPC grants are incorrect'; END IF;
END
$assertions$;

COMMIT;

-- Post-upgrade verification (run separately as read-only SELECTs):
-- SELECT p.oid::regprocedure, p.prosecdef, p.proconfig,
--        has_function_privilege('authenticated',p.oid,'EXECUTE') AS auth_exec,
--        has_function_privilege('anon',p.oid,'EXECUTE') AS anon_exec
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE n.nspname='public' AND p.proname IN ('record_finance_payment','update_finance_payment','delete_finance_payment');
-- SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND indexname LIKE 'finance_payments%';
-- SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass;
-- SELECT tgname,pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid IN
--   ('public.finance_payments'::regclass,'public.finance_expenses'::regclass,'public.finance_utility_bills'::regclass,
--    'public.finance_expense_allocations'::regclass,'public.finance_utility_bill_participants'::regclass,
--    'public.finance_utility_bill_allocations'::regclass) AND NOT tgisinternal;
-- SELECT tablename,policyname,cmd,roles,qual,with_check FROM pg_policies
-- WHERE schemaname='public' AND tablename='finance_payments'; -- SELECT remains; write policies removed.
-- SELECT has_table_privilege('authenticated','public.finance_payments','SELECT') AS auth_select,
--        has_table_privilege('authenticated','public.finance_payments','INSERT,UPDATE,DELETE') AS auth_mutation;
-- SELECT count(*) FROM public.finance_payments; -- must equal the pre-upgrade count.
--
-- Before COMMIT, ROLLBACK cancels the entire transaction if any check fails.
-- After COMMIT, rollback limitations: restoring a verified
-- pre-upgrade backup and carefully recreating the prior 7-arg RPC, grants,
-- policies, and constraint. Once new payments are written, reverting the RPC
-- does not undo those records. Never delete payment history to roll back.
