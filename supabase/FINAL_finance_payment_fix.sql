-- Homi Finance payment RPC compatibility repair.
-- Target project: Homi Production, ref fftzeorgratpytjdntiw.
-- Review before execution. This file has NOT been executed or PostgreSQL-tested.
-- It is a focused repair for record_finance_payment only; it does not apply
-- migrations or modify the Supabase migration history table.
-- IMPORTANT: direct payment INSERT/UPDATE/DELETE is revoked below. Existing
-- payment edit/delete RPCs are installed here because the frontend uses them;
-- no direct table write path is left enabled as a workaround.
--
-- Run this complete file as one transaction against the explicitly verified
-- project ref. PostgreSQL's database name alone does not identify a project.

BEGIN;

-- The exact observed 7-argument RPC and payment baseline must still be present.
-- Abort without changing data if the live schema has drifted or a prior/partial
-- repair has changed the function signature.
DO $preflight$
DECLARE
  v_function_count integer;
  v_semantic_constraint_count integer;
  v_column_grants bigint;
  v_bad bigint;
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'Unexpected database name; expected Supabase postgres';
  END IF;
  IF to_regclass('public.finance_payments') IS NULL
     OR to_regclass('public.finance_expenses') IS NULL
     OR to_regclass('public.finance_utility_bills') IS NULL
     OR to_regclass('public.household_members') IS NULL THEN
    RAISE EXCEPTION 'Required Finance/household baseline tables are missing';
  END IF;
  IF to_regprocedure('public.is_finance_household_member(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Household authorization function is missing';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure('public.is_finance_household_member(uuid)')) THEN
    RAISE EXCEPTION 'Household authorization helper must remain SECURITY DEFINER';
  END IF;
  IF to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text)') IS NULL
     OR to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Expected the existing 7-argument RPC and no 8-argument overload';
  END IF;
  SELECT count(*) INTO v_function_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='record_finance_payment';
  IF v_function_count <> 1 THEN
    RAISE EXCEPTION 'Unexpected additional record_finance_payment overload(s): %',v_function_count;
  END IF;

  SELECT count(*) INTO v_semantic_constraint_count
  FROM pg_constraint
  WHERE conrelid='public.finance_payments'::regclass AND contype='u'
    AND pg_get_constraintdef(oid)='UNIQUE (household_id, obligation_type, expense_id, bill_id, payer_user_id, amount_sen, payment_date)';
  IF v_semantic_constraint_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one legacy semantic payment unique constraint; found %',v_semantic_constraint_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='finance_payments'
      AND column_name='idempotency_key' AND data_type='uuid' AND is_nullable='NO'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a
      JOIN pg_class c ON c.oid=a.attrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relname='finance_payments'
      AND a.attname='idempotency_key'
      AND pg_get_expr(d.adbin,d.adrelid) LIKE 'gen_random_uuid%'
  ) THEN
    RAISE EXCEPTION 'finance_payments.idempotency_key must be uuid NOT NULL with a generated UUID default';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='payer_user_id' AND data_type='uuid')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='recipient_user_id' AND data_type='uuid')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='amount_sen' AND data_type='integer')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='payment_date' AND data_type='date')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='method' AND data_type='text')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='note' AND data_type='text')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='updated_at') THEN
    RAISE EXCEPTION 'finance_payments is missing a required payment column or has an incompatible type';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='household_id' AND data_type='uuid')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='obligation_type' AND data_type='text')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='expense_id' AND data_type='uuid')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_payments' AND column_name='bill_id' AND data_type='uuid') THEN
    RAISE EXCEPTION 'finance_payments is missing a required obligation/household column or has an incompatible type';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_expenses' AND column_name='total_sen' AND data_type='integer')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_utility_bills' AND column_name='total_sen' AND data_type='integer')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_utility_bills' AND column_name='status' AND data_type='text')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_utility_bills' AND column_name='updated_at') THEN
    RAISE EXCEPTION 'Finance obligation total/bill status columns are missing or incompatible';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_expenses'::regclass AND conname='finance_expenses_id_household_id_key' AND contype='u' AND convalidated)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_utility_bills'::regclass AND conname='finance_utility_bills_id_household_id_key' AND contype='u' AND convalidated) THEN
    RAISE EXCEPTION 'Composite unique parent keys required for payment household FKs are missing';
  END IF;

  SELECT count(*) INTO v_bad FROM (
    SELECT household_id,idempotency_key FROM public.finance_payments
    GROUP BY household_id,idempotency_key HAVING count(*) > 1
  ) d;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Duplicate household/idempotency keys block the unique index: % groups',v_bad; END IF;

  SELECT count(*) INTO v_bad FROM public.finance_payments p
    LEFT JOIN public.finance_expenses e ON e.id=p.expense_id AND e.household_id=p.household_id
    WHERE p.obligation_type='expense' AND e.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Expense payment parent/household mismatches block the FK: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_payments p
    LEFT JOIN public.finance_utility_bills b ON b.id=p.bill_id AND b.household_id=p.household_id
    WHERE p.obligation_type='utility_bill' AND b.id IS NULL;
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bill payment parent/household mismatches block the FK: % rows',v_bad; END IF;

  SELECT count(*) INTO v_bad FROM public.finance_expenses e
    WHERE e.total_sen < (SELECT coalesce(sum(p.amount_sen),0) FROM public.finance_payments p WHERE p.expense_id=e.id AND p.household_id=e.household_id);
  IF v_bad > 0 THEN RAISE EXCEPTION 'Expenses below their recorded payment totals need review: % rows',v_bad; END IF;
  SELECT count(*) INTO v_bad FROM public.finance_utility_bills b
    WHERE b.total_sen < (SELECT coalesce(sum(p.amount_sen),0) FROM public.finance_payments p WHERE p.bill_id=b.id AND p.household_id=b.household_id);
  IF v_bad > 0 THEN RAISE EXCEPTION 'Bills below their recorded payment totals need review: % rows',v_bad; END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass AND conname IN ('finance_payment_expense_household_fk','finance_payment_bill_household_fk')) THEN
    RAISE EXCEPTION 'A targeted payment household FK name is already present; inspect it before continuing';
  END IF;

  -- Record the currently visible column-level grants for review. The later
  -- dynamic REVOKE covers every current column, including future schema drift.
  SELECT count(*) INTO v_column_grants
  FROM pg_attribute a
  JOIN pg_class c ON c.oid=a.attrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace
  CROSS JOIN LATERAL aclexplode(a.attacl) acl
  WHERE n.nspname='public' AND c.relname='finance_payments'
    AND a.attnum>0 AND NOT a.attisdropped
    AND acl.grantee IN (0::oid,
      (SELECT oid FROM pg_roles WHERE rolname='anon'),
      (SELECT oid FROM pg_roles WHERE rolname='authenticated'))
    AND acl.privilege_type IN ('INSERT','UPDATE');
  RAISE NOTICE 'Column-level payment INSERT/UPDATE grants to PUBLIC, anon, or authenticated found: %',v_column_grants;
END
$preflight$;

-- Remove the old uniqueness rule that treated identical legitimate split
-- payments as duplicates. Preserve every row; retries are protected by key.
DO $drop_semantic_unique$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='public.finance_payments'::regclass AND contype='u'
      AND pg_get_constraintdef(oid)='UNIQUE (household_id, obligation_type, expense_id, bill_id, payer_user_id, amount_sen, payment_date)'
  LOOP
    EXECUTE format('ALTER TABLE public.finance_payments DROP CONSTRAINT %I',r.conname);
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.finance_payments'::regclass AND contype='u'
      AND pg_get_constraintdef(oid)='UNIQUE (household_id, obligation_type, expense_id, bill_id, payer_user_id, amount_sen, payment_date)'
  ) THEN
    RAISE EXCEPTION 'Legacy semantic payment unique constraint remains after removal';
  END IF;
END
$drop_semantic_unique$;

CREATE UNIQUE INDEX finance_payments_household_idempotency_key_uidx
  ON public.finance_payments(household_id,idempotency_key);

-- Prevent payment records from crossing household obligation boundaries or
-- being cascaded away when an obligation is deleted.
ALTER TABLE public.finance_payments
  ADD CONSTRAINT finance_payment_expense_household_fk
  FOREIGN KEY(expense_id,household_id)
  REFERENCES public.finance_expenses(id,household_id) ON DELETE RESTRICT;
ALTER TABLE public.finance_payments
  ADD CONSTRAINT finance_payment_bill_household_fk
  FOREIGN KEY(bill_id,household_id)
  REFERENCES public.finance_utility_bills(id,household_id) ON DELETE RESTRICT;

-- Ensure a payment's identities are current members. This trigger function is
-- internal only and is not exposed as a client RPC.
CREATE OR REPLACE FUNCTION public.finance_require_payment_members()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.household_members
    WHERE household_id=NEW.household_id AND user_id=NEW.payer_user_id
  ) OR (
    NEW.recipient_user_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.household_members
      WHERE household_id=NEW.household_id AND user_id=NEW.recipient_user_id
    )
  ) THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_IDENTITY_NOT_MEMBER' USING errcode='23503';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finance_require_payment_members() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER finance_payment_member_guard
  BEFORE INSERT OR UPDATE OF household_id,payer_user_id,recipient_user_id
  ON public.finance_payments FOR EACH ROW
  EXECUTE FUNCTION public.finance_require_payment_members();

-- Payment mutations must use this household-authorized RPC. Keep SELECT RLS;
-- remove direct write paths so they cannot bypass its locking/idempotency.
REVOKE ALL ON FUNCTION public.is_finance_household_member(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.is_finance_household_member(uuid) TO authenticated;
DROP POLICY IF EXISTS finance_payments_insert ON public.finance_payments;
DROP POLICY IF EXISTS finance_payments_update ON public.finance_payments;
DROP POLICY IF EXISTS finance_payments_delete ON public.finance_payments;
REVOKE INSERT,UPDATE,DELETE ON public.finance_payments FROM PUBLIC,anon,authenticated;
-- PostgreSQL supports column-level INSERT and UPDATE grants, but no
-- column-level DELETE privilege. Revoke any column grants explicitly too.
DO $revoke_column_grants$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT attname FROM pg_attribute
    WHERE attrelid='public.finance_payments'::regclass AND attnum>0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I) ON TABLE public.finance_payments FROM PUBLIC,anon,authenticated',
      r.attname
    );
  END LOOP;
END
$revoke_column_grants$;

DROP FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text);
CREATE FUNCTION public.record_finance_payment(
  p_obligation_type text,
  p_obligation_id uuid,
  p_amount_sen integer,
  p_payment_date date,
  p_payer_user_id uuid,
  p_method text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_idempotency_key uuid DEFAULT pg_catalog.gen_random_uuid()
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE
  v_household_id uuid;
  v_total_sen bigint;
  v_paid_sen bigint;
  v_payment_id uuid;
  v_existing public.finance_payments%rowtype;
BEGIN
  IF p_amount_sen IS NULL OR p_amount_sen<=0 OR p_payment_date IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'FINANCE_INVALID_PAYMENT' USING errcode='22023';
  END IF;

  -- Lock the parent first. Concurrent payment calls for this obligation then
  -- serialize before computing the remaining amount.
  IF p_obligation_type='expense' THEN
    SELECT household_id,total_sen INTO v_household_id,v_total_sen
      FROM public.finance_expenses WHERE id=p_obligation_id FOR UPDATE;
  ELSIF p_obligation_type='utility_bill' THEN
    SELECT household_id,total_sen INTO v_household_id,v_total_sen
      FROM public.finance_utility_bills WHERE id=p_obligation_id FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'FINANCE_INVALID_TYPE' USING errcode='22023';
  END IF;
  IF v_household_id IS NULL THEN RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002'; END IF;
  IF NOT public.is_finance_household_member(v_household_id)
     OR p_payer_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501';
  END IF;

  -- Retry with an identical key and payload returns the original row. A key
  -- reused for a different request is rejected without changing that row.
  SELECT * INTO v_existing FROM public.finance_payments
    WHERE household_id=v_household_id AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_existing.obligation_type=p_obligation_type
       AND coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id
       AND v_existing.payer_user_id=p_payer_user_id
       AND v_existing.amount_sen=p_amount_sen
       AND v_existing.payment_date=p_payment_date
       AND v_existing.method IS NOT DISTINCT FROM p_method
       AND v_existing.note IS NOT DISTINCT FROM p_note THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'FINANCE_IDEMPOTENCY_KEY_REUSED' USING errcode='23505';
  END IF;

  SELECT coalesce(sum(amount_sen),0) INTO v_paid_sen
    FROM public.finance_payments
    WHERE household_id=v_household_id AND obligation_type=p_obligation_type
      AND ((p_obligation_type='expense' AND expense_id=p_obligation_id)
        OR (p_obligation_type='utility_bill' AND bill_id=p_obligation_id));
  IF v_paid_sen+p_amount_sen>v_total_sen THEN
    RAISE EXCEPTION 'FINANCE_EXCEEDS_REMAINING' USING errcode='P0003';
  END IF;

  INSERT INTO public.finance_payments(
    household_id,obligation_type,expense_id,bill_id,payer_user_id,
    amount_sen,payment_date,method,note,idempotency_key
  ) VALUES (
    v_household_id,p_obligation_type,
    CASE WHEN p_obligation_type='expense' THEN p_obligation_id END,
    CASE WHEN p_obligation_type='utility_bill' THEN p_obligation_id END,
    p_payer_user_id,p_amount_sen,p_payment_date,p_method,p_note,p_idempotency_key
  ) ON CONFLICT(household_id,idempotency_key) DO NOTHING
  RETURNING id INTO v_payment_id;

  -- The unique index resolves same-key races across different obligations.
  -- Validate the winner's complete payload before returning it.
  IF v_payment_id IS NULL THEN
    SELECT * INTO v_existing FROM public.finance_payments
      WHERE household_id=v_household_id AND idempotency_key=p_idempotency_key;
    IF v_existing.obligation_type=p_obligation_type
       AND coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id
       AND v_existing.payer_user_id=p_payer_user_id
       AND v_existing.amount_sen=p_amount_sen
       AND v_existing.payment_date=p_payment_date
       AND v_existing.method IS NOT DISTINCT FROM p_method
       AND v_existing.note IS NOT DISTINCT FROM p_note THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'FINANCE_IDEMPOTENCY_KEY_REUSED' USING errcode='23505';
  END IF;

  IF p_obligation_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid_sen
      FROM public.finance_payments
      WHERE household_id=v_household_id AND bill_id=p_obligation_id;
    UPDATE public.finance_utility_bills
      SET status=CASE WHEN v_paid_sen>=v_total_sen THEN 'settled'
                      WHEN v_paid_sen>0 THEN 'partially_settled'
                      ELSE 'pending' END,
          updated_at=pg_catalog.now()
      WHERE id=p_obligation_id AND household_id=v_household_id;
  END IF;
  RETURN v_payment_id;
END $$;

REVOKE ALL ON FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) TO authenticated;

-- These RPC signatures and argument names match paymentService.ts. They are
-- installed alongside record_finance_payment so revoking direct table writes
-- does not silently remove the frontend's edit/delete paths.
CREATE OR REPLACE FUNCTION public.update_finance_payment(
  p_payment_id uuid,
  p_household_id uuid,
  p_amount_sen integer,
  p_payment_date date,
  p_method text,
  p_note text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE
  v_type text;
  v_obligation uuid;
  v_original_household uuid;
  v_original_type text;
  v_original_obligation uuid;
  v_locked_household uuid;
  v_locked_type text;
  v_locked_obligation uuid;
  v_total bigint;
  v_paid bigint;
BEGIN
  IF p_amount_sen IS NULL OR p_amount_sen<=0 OR p_payment_date IS NULL THEN
    RAISE EXCEPTION 'FINANCE_INVALID_PAYMENT' USING errcode='22023';
  END IF;
  IF NOT public.is_finance_household_member(p_household_id) THEN
    RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501';
  END IF;
  SELECT household_id,obligation_type,coalesce(expense_id,bill_id)
    INTO v_original_household,v_original_type,v_original_obligation
    FROM public.finance_payments
    WHERE id=p_payment_id AND household_id=p_household_id;
  IF NOT FOUND OR v_original_obligation IS NULL THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002';
  END IF;
  IF v_original_household IS DISTINCT FROM p_household_id THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_CHANGED' USING errcode='40001';
  END IF;
  v_type := v_original_type;
  v_obligation := v_original_obligation;

  -- Always lock the parent before totaling payments. Record, edit, and delete
  -- serialize on this same row, including concurrent edits of different rows.
  IF v_type='expense' THEN
    SELECT total_sen INTO v_total FROM public.finance_expenses
      WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  ELSE
    SELECT total_sen INTO v_total FROM public.finance_utility_bills
      WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  END IF;
  IF v_total IS NULL THEN
    RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002';
  END IF;
  SELECT household_id,obligation_type,coalesce(expense_id,bill_id)
    INTO v_locked_household,v_locked_type,v_locked_obligation
    FROM public.finance_payments WHERE id=p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_locked_obligation IS NULL THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002';
  END IF;
  IF v_locked_household IS DISTINCT FROM v_original_household
     OR v_locked_type IS DISTINCT FROM v_original_type
     OR v_locked_obligation IS DISTINCT FROM v_original_obligation THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_CHANGED' USING errcode='40001';
  END IF;

  SELECT coalesce(sum(amount_sen),0) INTO v_paid
    FROM public.finance_payments
    WHERE household_id=p_household_id AND obligation_type=v_type
      AND ((v_type='expense' AND expense_id=v_obligation)
        OR (v_type='utility_bill' AND bill_id=v_obligation))
      AND id<>p_payment_id;
  IF v_paid+p_amount_sen>v_total THEN
    RAISE EXCEPTION 'FINANCE_EXCEEDS_REMAINING' USING errcode='P0003';
  END IF;

  UPDATE public.finance_payments
    SET amount_sen=p_amount_sen,payment_date=p_payment_date,
        method=p_method,note=p_note,updated_at=pg_catalog.now()
    WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid
      FROM public.finance_payments
      WHERE household_id=p_household_id AND bill_id=v_obligation;
    UPDATE public.finance_utility_bills
      SET status=CASE WHEN v_paid>=v_total THEN 'settled'
                      WHEN v_paid>0 THEN 'partially_settled'
                      ELSE 'pending' END,
          updated_at=pg_catalog.now()
      WHERE id=v_obligation AND household_id=p_household_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.delete_finance_payment(
  p_payment_id uuid,
  p_household_id uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public AS $$
DECLARE
  v_type text;
  v_obligation uuid;
  v_original_household uuid;
  v_original_type text;
  v_original_obligation uuid;
  v_locked_household uuid;
  v_locked_type text;
  v_locked_obligation uuid;
  v_total bigint;
  v_paid bigint;
BEGIN
  IF NOT public.is_finance_household_member(p_household_id) THEN
    RAISE EXCEPTION 'FINANCE_NOT_AUTHORISED' USING errcode='42501';
  END IF;
  SELECT household_id,obligation_type,coalesce(expense_id,bill_id)
    INTO v_original_household,v_original_type,v_original_obligation
    FROM public.finance_payments
    WHERE id=p_payment_id AND household_id=p_household_id;
  IF NOT FOUND OR v_original_obligation IS NULL THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002';
  END IF;
  IF v_original_household IS DISTINCT FROM p_household_id THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_CHANGED' USING errcode='40001';
  END IF;
  v_type := v_original_type;
  v_obligation := v_original_obligation;

  -- Parent-first locking matches record/edit and protects bill totals/status.
  IF v_type='utility_bill' THEN
    SELECT total_sen INTO v_total FROM public.finance_utility_bills
      WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  ELSE
    SELECT total_sen INTO v_total FROM public.finance_expenses
      WHERE id=v_obligation AND household_id=p_household_id FOR UPDATE;
  END IF;
  IF v_total IS NULL THEN
    RAISE EXCEPTION 'FINANCE_OBLIGATION_NOT_FOUND' USING errcode='P0002';
  END IF;
  SELECT household_id,obligation_type,coalesce(expense_id,bill_id)
    INTO v_locked_household,v_locked_type,v_locked_obligation
    FROM public.finance_payments WHERE id=p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_locked_obligation IS NULL THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_NOT_FOUND' USING errcode='P0002';
  END IF;
  IF v_locked_household IS DISTINCT FROM v_original_household
     OR v_locked_type IS DISTINCT FROM v_original_type
     OR v_locked_obligation IS DISTINCT FROM v_original_obligation THEN
    RAISE EXCEPTION 'FINANCE_PAYMENT_CHANGED' USING errcode='40001';
  END IF;

  DELETE FROM public.finance_payments
    WHERE id=p_payment_id AND household_id=p_household_id;
  IF v_type='utility_bill' THEN
    SELECT coalesce(sum(amount_sen),0) INTO v_paid
      FROM public.finance_payments
      WHERE household_id=p_household_id AND bill_id=v_obligation;
    UPDATE public.finance_utility_bills
      SET status=CASE WHEN v_paid>=v_total THEN 'settled'
                      WHEN v_paid>0 THEN 'partially_settled'
                      ELSE 'pending' END,
          updated_at=pg_catalog.now()
      WHERE id=v_obligation AND household_id=p_household_id;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.update_finance_payment(uuid,uuid,integer,date,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.delete_finance_payment(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.update_finance_payment(uuid,uuid,integer,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_finance_payment(uuid,uuid) TO authenticated;

-- In-transaction verification: any failed assertion aborts the whole repair.
DO $assertions$
DECLARE
  v_rpc oid;
  v_update_rpc oid;
  v_delete_rpc oid;
  v_member_helper oid;
BEGIN
  v_member_helper := to_regprocedure('public.is_finance_household_member(uuid)');
  v_rpc := to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid)');
  v_update_rpc := to_regprocedure('public.update_finance_payment(uuid,uuid,integer,date,text,text)');
  v_delete_rpc := to_regprocedure('public.delete_finance_payment(uuid,uuid)');
  IF v_rpc IS NULL OR to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Expected only the eight-argument payment RPC after upgrade';
  END IF;
  IF v_update_rpc IS NULL OR v_delete_rpc IS NULL THEN
    RAISE EXCEPTION 'Expected payment update and delete RPCs after upgrade';
  END IF;
  IF v_member_helper IS NULL OR NOT (SELECT prosecdef FROM pg_proc WHERE oid=v_member_helper) THEN
    RAISE EXCEPTION 'Household membership helper is missing or not SECURITY DEFINER';
  END IF;
  IF NOT has_function_privilege('authenticated',v_member_helper,'EXECUTE')
     OR has_function_privilege('anon',v_member_helper,'EXECUTE') THEN
    RAISE EXCEPTION 'Household membership helper must be executable by authenticated and not anon';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    WHERE p.oid=v_member_helper AND acl.grantee=0::oid AND acl.privilege_type='EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC must not have EXECUTE on the household membership helper';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid IN (v_rpc,v_update_rpc,v_delete_rpc)
      AND (NOT prosecdef OR NOT (proconfig @> ARRAY['search_path=pg_catalog, public']))
  ) THEN
    RAISE EXCEPTION 'One or more payment RPCs lack SECURITY DEFINER or the restricted search_path';
  END IF;
  IF NOT has_function_privilege('authenticated',v_rpc,'EXECUTE')
     OR NOT has_function_privilege('authenticated',v_update_rpc,'EXECUTE')
     OR NOT has_function_privilege('authenticated',v_delete_rpc,'EXECUTE')
     OR has_function_privilege('anon',v_rpc,'EXECUTE')
     OR has_function_privilege('anon',v_update_rpc,'EXECUTE')
     OR has_function_privilege('anon',v_delete_rpc,'EXECUTE') THEN
    RAISE EXCEPTION 'Payment RPCs must be executable by authenticated and not anon';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    WHERE p.oid IN (v_rpc,v_update_rpc,v_delete_rpc)
      AND acl.privilege_type='EXECUTE'
      AND acl.grantee NOT IN (p.proowner,(SELECT oid FROM pg_roles WHERE rolname='authenticated'))
  ) THEN
    RAISE EXCEPTION 'A payment RPC is executable by a role other than its owner or authenticated';
  END IF;
  IF (SELECT proargnames FROM pg_proc WHERE oid=v_rpc) IS DISTINCT FROM
       ARRAY['p_obligation_type','p_obligation_id','p_amount_sen','p_payment_date','p_payer_user_id','p_method','p_note','p_idempotency_key']::text[]
     OR (SELECT proargnames FROM pg_proc WHERE oid=v_update_rpc) IS DISTINCT FROM
       ARRAY['p_payment_id','p_household_id','p_amount_sen','p_payment_date','p_method','p_note']::text[]
     OR (SELECT proargnames FROM pg_proc WHERE oid=v_delete_rpc) IS DISTINCT FROM
       ARRAY['p_payment_id','p_household_id']::text[] THEN
    RAISE EXCEPTION 'Payment RPC argument names do not match the Finance frontend contract';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE c.relnamespace='public'::regnamespace AND c.relname='finance_payments_household_idempotency_key_uidx'
      AND i.indisunique AND i.indisvalid) THEN
    RAISE EXCEPTION 'Payment idempotency index verification failed';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass
      AND conname IN ('finance_payment_expense_household_fk','finance_payment_bill_household_fk') AND convalidated) <> 2 THEN
    RAISE EXCEPTION 'Payment household foreign-key verification failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.finance_payments'::regclass
      AND tgname='finance_payment_member_guard' AND tgenabled='O' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Payment household-member trigger verification failed';
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='public.finance_payments'::regclass) IS DISTINCT FROM true
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='finance_payments'
       AND cmd='SELECT' AND roles @> ARRAY['authenticated']::name[]) THEN
    RAISE EXCEPTION 'Payment RLS or authenticated SELECT policy verification failed';
  END IF;
  IF has_table_privilege('authenticated','public.finance_payments','INSERT')
     OR has_table_privilege('authenticated','public.finance_payments','UPDATE')
     OR has_table_privilege('authenticated','public.finance_payments','DELETE')
     OR has_table_privilege('anon','public.finance_payments','INSERT')
     OR has_table_privilege('anon','public.finance_payments','UPDATE')
     OR has_table_privilege('anon','public.finance_payments','DELETE')
     OR has_any_column_privilege('authenticated','public.finance_payments','INSERT')
     OR has_any_column_privilege('authenticated','public.finance_payments','UPDATE')
     OR has_any_column_privilege('anon','public.finance_payments','INSERT')
     OR has_any_column_privilege('anon','public.finance_payments','UPDATE') THEN
    RAISE EXCEPTION 'Direct table or column payment mutation privilege remains for anon/authenticated';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='finance_payments'
      AND cmd IN ('INSERT','UPDATE','DELETE','ALL')
      AND roles && ARRAY['public','anon','authenticated']::name[]
  ) THEN
    RAISE EXCEPTION 'A payment write RLS policy still applies to PUBLIC, anon, or authenticated';
  END IF;
END
$assertions$;

COMMIT;

-- Read-only post-checks (run separately after the transaction succeeds):
-- SELECT p.oid::regprocedure,p.prosecdef,p.proconfig,
--   has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
--   has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE n.nspname='public' AND p.proname IN ('record_finance_payment','update_finance_payment','delete_finance_payment');
-- SELECT has_function_privilege('authenticated','public.is_finance_household_member(uuid)','EXECUTE') AS authenticated_execute,
--        has_function_privilege('anon','public.is_finance_household_member(uuid)','EXECUTE') AS anon_execute,
--        EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
--          WHERE p.oid='public.is_finance_household_member(uuid)'::regprocedure AND a.grantee=0::oid AND a.privilege_type='EXECUTE') AS public_execute;
-- SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='finance_payments';
-- SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.finance_payments'::regclass;
-- SELECT tgname,pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid='public.finance_payments'::regclass AND NOT tgisinternal;
-- SELECT tablename,policyname,cmd,roles,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename='finance_payments';
-- SELECT count(*) FROM public.finance_payments; -- compare with pre-upgrade count; this script never deletes/updates payment rows.

-- The transaction is atomic until COMMIT. After commit, restoring the old
-- seven-argument function is not a full rollback: keep a verified backup and
-- account for any payments created after this repair. Never delete payment history.
