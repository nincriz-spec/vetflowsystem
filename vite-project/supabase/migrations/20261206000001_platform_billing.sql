-- =====================================================================
-- VETFLOW · Platform billing (your subscription business)
--
-- What VETFLOW bills each clinic: setup fee and monthly subscription.
-- Invoices, payments and numbered receipts, the date each clinic went
-- live, and balances with overdue status for reports.
--
-- Only platform admins can create or change anything here. Clinic owners
-- and administrators can READ their own clinic's invoices and receipts,
-- even while the clinic is suspended, so they can see what they owe.
-- =====================================================================

create type public.payment_method as enum
  ('bank_transfer', 'gcash', 'maya', 'cash', 'card', 'other');

create type public.invoice_item_kind as enum ('setup', 'subscription', 'other');

create type public.platform_invoice_status as enum ('issued', 'void');

-- Today's date in the Philippines (Supabase's clock runs on UTC).
create function public.manila_today()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Manila')::date; $$;

-- When each clinic's subscription started (its go-live date).
alter table public.subscriptions
  add column started_on date;

-- ---------------------------------------------------------------------
-- Your business details, printed on every invoice and receipt
-- ---------------------------------------------------------------------
create table public.platform_settings (
  id                    boolean primary key default true check (id),
  business_name         text not null default 'VETFLOW',
  owner_name            text not null default 'Crizel Nino',
  address               text,
  email                 text,
  phone                 text,
  tin                   text,
  payment_instructions  text,
  invoice_prefix        text not null default 'VS' check (invoice_prefix ~ '^[A-Z]{1,6}$'),
  receipt_prefix        text not null default 'VR' check (receipt_prefix ~ '^[A-Z]{1,6}$'),
  payment_terms_days    int  not null default 7 check (payment_terms_days between 0 and 60),
  updated_at            timestamptz not null default now()
);
insert into public.platform_settings default values;
create trigger platform_settings_updated_at before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- Running numbers per prefix and year: VS-2026-0001, VR-2026-0001 …
create table public.platform_counters (
  prefix      text not null,
  year        int  not null,
  last_value  int  not null default 0,
  primary key (prefix, year)
);

create function public.next_document_number(p_prefix text, p_date date)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_year int := extract(year from p_date)::int;
  v_next int;
begin
  insert into public.platform_counters (prefix, year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, year)
  do update set last_value = public.platform_counters.last_value + 1
  returning last_value into v_next;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_next::text, 4, '0'));
end;
$$;

-- ---------------------------------------------------------------------
-- Invoices, items and payments
-- ---------------------------------------------------------------------
create table public.platform_invoices (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete restrict,
  number          text not null unique,
  issue_date      date not null,
  due_date        date not null,
  period_start    date,
  period_end      date,
  -- Snapshots, so an issued invoice never changes when details change later.
  bill_to_name    text not null,
  bill_to_address text,
  bill_to_email   text,
  seller          jsonb not null,
  notes           text check (notes is null or length(notes) <= 1000),
  status          public.platform_invoice_status not null default 'issued',
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references auth.users (id) on delete set null,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (due_date >= issue_date),
  check (period_end is null or period_start is null or period_end >= period_start)
);
create index platform_invoices_clinic_idx on public.platform_invoices (clinic_id, issue_date desc);
-- A clinic is billed for a given month only once.
create unique index platform_invoices_one_per_period
  on public.platform_invoices (clinic_id, period_start)
  where period_start is not null and status = 'issued';

create table public.platform_invoice_items (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.platform_invoices (id) on delete cascade,
  kind        public.invoice_item_kind not null default 'other',
  description text not null check (length(trim(description)) between 1 and 200),
  quantity    numeric(10, 2) not null default 1 check (quantity > 0),
  unit_price  numeric(12, 2) not null check (unit_price >= 0),
  amount      numeric(12, 2) generated always as (round(quantity * unit_price, 2)) stored,
  position    int not null default 0
);
create index platform_invoice_items_invoice_idx on public.platform_invoice_items (invoice_id);

create table public.platform_payments (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.platform_invoices (id) on delete restrict,
  clinic_id       uuid not null references public.clinics (id) on delete restrict,
  receipt_number  text not null unique,
  amount          numeric(12, 2) not null check (amount > 0),
  method          public.payment_method not null,
  reference       text check (reference is null or length(reference) <= 120),
  paid_on         date not null,
  recorded_by     uuid references auth.users (id) on delete set null,
  recorded_at     timestamptz not null default now(),
  void_reason     text,
  voided_at       timestamptz,
  voided_by       uuid references auth.users (id) on delete set null
);
create index platform_payments_invoice_idx on public.platform_payments (invoice_id);
create index platform_payments_clinic_idx on public.platform_payments (clinic_id, paid_on desc);

-- Totals, amount paid, balance and payment status for every invoice.
-- security_invoker: the view obeys the same RLS as its tables.
create view public.platform_invoice_balances
with (security_invoker = true) as
select
  i.id, i.clinic_id, i.number, i.issue_date, i.due_date,
  i.period_start, i.period_end, i.status, i.bill_to_name,
  coalesce(t.total, 0)                        as total,
  coalesce(p.paid, 0)                         as paid,
  coalesce(t.total, 0) - coalesce(p.paid, 0)  as balance,
  p.last_paid_on,
  case
    when i.status = 'void' then 'void'
    when coalesce(p.paid, 0) >= coalesce(t.total, 0) then 'paid'
    when i.due_date < public.manila_today() then 'overdue'
    when coalesce(p.paid, 0) > 0 then 'partial'
    else 'unpaid'
  end as payment_status
from public.platform_invoices i
left join lateral (
  select sum(it.amount) as total from public.platform_invoice_items it where it.invoice_id = i.id
) t on true
left join lateral (
  select sum(pp.amount) as paid, max(pp.paid_on) as last_paid_on
  from public.platform_payments pp
  where pp.invoice_id = i.id and pp.voided_at is null
) p on true;

-- ---------------------------------------------------------------------
-- Who may read billing: platform admins, and the clinic's own owners and
-- administrators whatever the clinic's status.
-- ---------------------------------------------------------------------
create function public.manages_clinic_billing(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic_id
      and user_id = auth.uid()
      and is_active
      and role in ('owner', 'admin')
  );
$$;

create function public.require_platform_admin()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only VETFLOW administrators can manage subscription billing'
      using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Platform admin functions
-- ---------------------------------------------------------------------

-- Create an invoice. p_items: [{"kind":"setup","description":"…","quantity":1,"unit_price":12500}, …]
create function public.create_platform_invoice(
  p_clinic_id    uuid,
  p_items        jsonb,
  p_issue_date   date default null,
  p_due_date     date default null,
  p_period_start date default null,
  p_period_end   date default null,
  p_notes        text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  s        public.platform_settings;
  c        public.clinics;
  v_issue  date;
  v_id     uuid;
begin
  perform public.require_platform_admin();

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An invoice needs at least one item';
  end if;

  select * into s from public.platform_settings where id;
  select * into c from public.clinics where id = p_clinic_id;
  if c.id is null then
    raise exception 'Clinic not found';
  end if;

  v_issue := coalesce(p_issue_date, public.manila_today());

  insert into public.platform_invoices (
    clinic_id, number, issue_date, due_date, period_start, period_end,
    bill_to_name, bill_to_address, bill_to_email, seller, notes, created_by
  ) values (
    c.id,
    public.next_document_number(s.invoice_prefix, v_issue),
    v_issue,
    coalesce(p_due_date, v_issue + s.payment_terms_days),
    p_period_start, p_period_end,
    c.name, c.address, c.email,
    jsonb_build_object(
      'business_name', s.business_name, 'owner_name', s.owner_name,
      'address', s.address, 'email', s.email, 'phone', s.phone, 'tin', s.tin,
      'payment_instructions', s.payment_instructions
    ),
    nullif(trim(p_notes), ''),
    auth.uid()
  )
  returning id into v_id;

  insert into public.platform_invoice_items (invoice_id, kind, description, quantity, unit_price, position)
  select v_id,
         coalesce(x.kind, 'other')::public.invoice_item_kind,
         trim(x.description),
         coalesce(x.quantity, 1),
         x.unit_price,
         x.ord
  from rows from (
         jsonb_to_recordset(p_items) as (kind text, description text, quantity numeric, unit_price numeric)
       ) with ordinality as x(kind, description, quantity, unit_price, ord);

  perform public.log_event(c.id, 'platform_invoice.created', 'platform_invoice', v_id::text,
    jsonb_build_object('number', (select number from public.platform_invoices where id = v_id)));
  return v_id;
end;
$$;

-- Create the month's subscription invoice for every active clinic that
-- has not been billed for that month yet. Returns how many were created.
create function public.generate_subscription_invoices(p_month date)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_end   date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_count int := 0;
  r       record;
begin
  perform public.require_platform_admin();

  for r in
    select c.id, s.monthly_fee
    from public.clinics c
    join public.subscriptions s on s.clinic_id = c.id
    where c.status = 'active'
      and s.status <> 'cancelled'
      and (s.started_on is null or s.started_on <= v_end)
      and not exists (
        select 1 from public.platform_invoices i
        where i.clinic_id = c.id and i.period_start = v_start and i.status = 'issued'
      )
    order by c.name
  loop
    perform public.create_platform_invoice(
      r.id,
      jsonb_build_array(jsonb_build_object(
        'kind', 'subscription',
        'description', 'VETFLOW subscription · ' || to_char(v_start, 'FMMonth YYYY'),
        'quantity', 1,
        'unit_price', r.monthly_fee
      )),
      null, null, v_start, v_end, null
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Record a payment received from a clinic; returns the receipt number.
create function public.record_platform_payment(
  p_invoice_id uuid,
  p_amount     numeric,
  p_method     public.payment_method,
  p_reference  text default null,
  p_paid_on    date default null
)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  inv       public.platform_invoices;
  v_total   numeric;
  v_paid    numeric;
  v_paid_on date := coalesce(p_paid_on, public.manila_today());
  v_receipt text;
begin
  perform public.require_platform_admin();

  select * into inv from public.platform_invoices where id = p_invoice_id for update;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  if inv.status = 'void' then raise exception 'This invoice is void'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if v_paid_on > public.manila_today() then raise exception 'The payment date cannot be in the future'; end if;

  select coalesce(sum(amount), 0) into v_total from public.platform_invoice_items where invoice_id = inv.id;
  select coalesce(sum(amount), 0) into v_paid from public.platform_payments
    where invoice_id = inv.id and voided_at is null;

  if round(p_amount, 2) > v_total - v_paid then
    raise exception 'The amount is more than the balance of %', to_char(v_total - v_paid, 'FM999,999,990.00');
  end if;

  v_receipt := public.next_document_number(
    (select receipt_prefix from public.platform_settings where id), v_paid_on);

  insert into public.platform_payments
    (invoice_id, clinic_id, receipt_number, amount, method, reference, paid_on, recorded_by)
  values
    (inv.id, inv.clinic_id, v_receipt, round(p_amount, 2), p_method, nullif(trim(p_reference), ''), v_paid_on, auth.uid());

  perform public.log_event(inv.clinic_id, 'platform_payment.recorded', 'platform_invoice', inv.id::text,
    jsonb_build_object('invoice', inv.number, 'receipt', v_receipt, 'amount', round(p_amount, 2), 'method', p_method));
  return v_receipt;
end;
$$;

-- Corrections keep a record: a receipt is voided with a reason, never edited or deleted.
create function public.void_platform_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  pay public.platform_payments;
begin
  perform public.require_platform_admin();
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for voiding the receipt'; end if;

  select * into pay from public.platform_payments where id = p_payment_id for update;
  if pay.id is null then raise exception 'Payment not found'; end if;
  if pay.voided_at is not null then raise exception 'This receipt is already void'; end if;

  update public.platform_payments
     set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = pay.id;

  perform public.log_event(pay.clinic_id, 'platform_payment.voided', 'platform_payment', pay.id::text,
    jsonb_build_object('receipt', pay.receipt_number, 'amount', pay.amount, 'reason', trim(p_reason)));
end;
$$;

create function public.void_platform_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  inv public.platform_invoices;
begin
  perform public.require_platform_admin();
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for voiding the invoice'; end if;

  select * into inv from public.platform_invoices where id = p_invoice_id for update;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  if inv.status = 'void' then raise exception 'This invoice is already void'; end if;
  if exists (select 1 from public.platform_payments where invoice_id = inv.id and voided_at is null) then
    raise exception 'Void its receipts first: this invoice has payments recorded';
  end if;

  update public.platform_invoices
     set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = inv.id;

  perform public.log_event(inv.clinic_id, 'platform_invoice.voided', 'platform_invoice', inv.id::text,
    jsonb_build_object('number', inv.number, 'reason', trim(p_reason)));
end;
$$;

-- Activating a clinic for the first time records its go-live date.
create or replace function public.set_clinic_status(p_clinic_id uuid, p_status public.clinic_status)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only VETFLOW administrators can change clinic status' using errcode = '42501';
  end if;
  update public.clinics set status = p_status where id = p_clinic_id;
  if not found then
    raise exception 'Clinic not found';
  end if;
  if p_status = 'active' then
    update public.subscriptions
       set started_on = coalesce(started_on, public.manila_today()),
           status = case when status in ('trial', 'suspended') then 'active'::public.subscription_status else status end
     where clinic_id = p_clinic_id;
  elsif p_status in ('suspended', 'cancelled') then
    update public.subscriptions
       set status = p_status::text::public.subscription_status
     where clinic_id = p_clinic_id;
  end if;
  perform public.log_event(p_clinic_id, 'clinic.status_changed', 'clinic', p_clinic_id::text,
                           jsonb_build_object('status', p_status));
end;
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.platform_settings      enable row level security;
alter table public.platform_counters      enable row level security;
alter table public.platform_invoices      enable row level security;
alter table public.platform_invoice_items enable row level security;
alter table public.platform_payments      enable row level security;

create policy "platform_settings: admins read" on public.platform_settings
  for select to authenticated using (public.is_platform_admin());
create policy "platform_settings: admins update" on public.platform_settings
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "platform_invoices: read" on public.platform_invoices
  for select to authenticated
  using (public.is_platform_admin() or public.manages_clinic_billing(clinic_id));

create policy "platform_invoice_items: read" on public.platform_invoice_items
  for select to authenticated
  using (exists (select 1 from public.platform_invoices i where i.id = invoice_id));

create policy "platform_payments: read" on public.platform_payments
  for select to authenticated
  using (public.is_platform_admin() or public.manages_clinic_billing(clinic_id));

-- Clinic owners and admins keep seeing their subscription while suspended.
drop policy "subscriptions: clinic managers read" on public.subscriptions;
create policy "subscriptions: clinic managers read" on public.subscriptions
  for select to authenticated using (public.manages_clinic_billing(clinic_id));

-- ---------------------------------------------------------------------
-- Privileges: read access only; every change goes through the functions.
-- ---------------------------------------------------------------------
revoke all on public.platform_settings, public.platform_counters, public.platform_invoices,
              public.platform_invoice_items, public.platform_payments, public.platform_invoice_balances
  from anon, authenticated;

grant select on public.platform_settings, public.platform_invoices, public.platform_invoice_items,
                public.platform_payments, public.platform_invoice_balances
  to authenticated;
grant update (business_name, owner_name, address, email, phone, tin, payment_instructions,
              invoice_prefix, receipt_prefix, payment_terms_days)
  on public.platform_settings to authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public.next_document_number(text, date) from authenticated;
grant execute on function
  public.manila_today(),
  public.manages_clinic_billing(uuid),
  public.require_platform_admin(),
  public.create_platform_invoice(uuid, jsonb, date, date, date, date, text),
  public.generate_subscription_invoices(date),
  public.record_platform_payment(uuid, numeric, public.payment_method, text, date),
  public.void_platform_payment(uuid, text),
  public.void_platform_invoice(uuid, text),
  public.set_clinic_status(uuid, public.clinic_status)
  to authenticated;
