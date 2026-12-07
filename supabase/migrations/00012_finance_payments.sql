-- Homi migration 00012: Finance payments (PROPOSAL — NOT DEPLOYED).
-- A payment is money already paid toward ONE obligation (expense or utility
-- bill). Duplicate prevention is enforced by a unique constraint on the
-- semantic identity (obligation, payer, amount, date) plus an idempotency key.
-- Overpayment is rejected by a transactional RPC (00013).

create table public.finance_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  obligation_type text not null check (obligation_type in ('expense', 'utility_bill')),
  expense_id uuid references public.finance_expenses (id),
  bill_id uuid references public.finance_utility_bills (id),
  -- Exactly one obligation reference must be set, matching the type.
  constraint finance_payment_single_obligation check (
    (obligation_type = 'expense' and expense_id is not null and bill_id is null)
    or (obligation_type = 'utility_bill' and bill_id is not null and expense_id is null)
  ),
  payer_user_id uuid not null references public.profiles (id),
  recipient_user_id uuid references public.profiles (id),
  amount_sen integer not null check (amount_sen > 0),
  payment_date date not null,
  method text check (method is null or char_length(method) <= 40),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'confirmed' check (status = 'confirmed'),
  idempotency_key uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- NULLS in the non-applicable obligation column must not weaken duplicate
-- prevention. Separate partial indexes make the semantic key fully unique.
create unique index finance_payments_expense_semantic_unique
  on public.finance_payments (household_id, expense_id, payer_user_id, amount_sen, payment_date)
  where obligation_type = 'expense';

create unique index finance_payments_bill_semantic_unique
  on public.finance_payments (household_id, bill_id, payer_user_id, amount_sen, payment_date)
  where obligation_type = 'utility_bill';

comment on table public.finance_payments is
  'Recorded payments toward finance obligations. Authoritative for settlement status (PROPOSED, not deployed).';

create index finance_payments_household_idx on public.finance_payments (household_id, payment_date desc);
create index finance_payments_expense_idx on public.finance_payments (expense_id) where expense_id is not null;
create index finance_payments_bill_idx on public.finance_payments (bill_id) where bill_id is not null;
create index finance_payments_payer_idx on public.finance_payments (payer_user_id);

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_payments enable row level security;
revoke all on table public.finance_payments from public, anon;
