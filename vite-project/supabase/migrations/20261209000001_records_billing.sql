-- =====================================================================
-- VETFLOW · Medical records and clinic billing
--
-- Medical records: consultations (symptoms, observations, diagnosis,
-- treatment plan, follow-up), vaccinations, lab results with files.
-- Only veterinarians, clinic admins and owners write them; a consultation
-- is a draft until a vet finalises it, and only finalised ones reach the
-- pet owner on the clinic website.
--
-- Billing: a clinic bills its clients (consultation, treatment, medicine,
-- service charges, discounts), takes full or partial payments, and issues
-- numbered invoices and receipts that clients see on the website.
--
-- Run once, after 20261208000001_pet_health.sql.
-- =====================================================================

-- =====================================================================
-- MEDICAL RECORDS
-- =====================================================================
create type public.consultation_status as enum ('draft', 'final');

create table public.consultations (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null,
  pet_id          uuid not null,
  appointment_id  uuid references public.appointments (id) on delete set null,
  vet_id          uuid references public.profiles (id) on delete set null default auth.uid(),
  visit_date      date not null,
  reason          text check (reason is null or length(reason) <= 300),
  symptoms        text check (symptoms is null or length(symptoms) <= 2000),
  observations    text check (observations is null or length(observations) <= 4000),
  weight_kg       numeric(6, 2) check (weight_kg is null or weight_kg > 0),
  temperature_c   numeric(4, 1) check (temperature_c is null or temperature_c between 30 and 45),
  diagnosis       text check (diagnosis is null or length(diagnosis) <= 2000),
  treatment_plan  text check (treatment_plan is null or length(treatment_plan) <= 4000),
  follow_up_date  date,
  follow_up_note  text check (follow_up_note is null or length(follow_up_note) <= 500),
  status          public.consultation_status not null default 'draft',
  finalised_at    timestamptz,
  finalised_by    uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade,
  unique (id, clinic_id)
);
create index consultations_pet_idx on public.consultations (pet_id, visit_date desc);

create table public.vaccinations (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null,
  pet_id          uuid not null,
  consultation_id uuid references public.consultations (id) on delete set null,
  vaccine         text not null check (length(trim(vaccine)) between 1 and 120),
  kind            text not null default 'vaccine' check (kind in ('vaccine', 'deworming', 'flea_tick')),
  given_on        date not null,
  next_due        date check (next_due is null or next_due > given_on),
  batch_no        text check (batch_no is null or length(batch_no) <= 60),
  notes           text check (notes is null or length(notes) <= 500),
  given_by        uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index vaccinations_pet_idx on public.vaccinations (pet_id, given_on desc);
create index vaccinations_due_idx on public.vaccinations (clinic_id, next_due);

create table public.lab_results (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null,
  pet_id          uuid not null,
  consultation_id uuid references public.consultations (id) on delete set null,
  test_name       text not null check (length(trim(test_name)) between 1 and 120),
  taken_on        date not null,
  result          text check (result is null or length(result) <= 4000),
  file_path       text check (file_path is null or length(file_path) <= 300),
  file_name       text check (file_name is null or length(file_name) <= 200),
  recorded_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index lab_results_pet_idx on public.lab_results (pet_id, taken_on desc);

-- Prescriptions can belong to a consultation.
alter table public.pet_medications add column consultation_id uuid references public.consultations (id) on delete set null;

create trigger consultations_updated_at before update on public.consultations for each row execute function public.set_updated_at();

-- Linked records must be for the same pet; a final consultation is locked.
create function public.check_consultation()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'final' then
    raise exception 'This consultation is finalised and can no longer be changed. Add a new one instead.';
  end if;
  if new.appointment_id is not null
     and not exists (select 1 from public.appointments where id = new.appointment_id and pet_id = new.pet_id) then
    raise exception 'That appointment is for another pet';
  end if;
  if new.status = 'final' then
    if not public.has_clinic_role(new.clinic_id, array['owner', 'admin', 'veterinarian']::public.clinic_role[])
       and auth.uid() is not null then
      raise exception 'Only a veterinarian can finalise a consultation';
    end if;
    new.finalised_at := now();
    new.finalised_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger consultations_check before insert or update on public.consultations
  for each row execute function public.check_consultation();

create function public.check_record_consultation()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.consultation_id is not null
     and not exists (select 1 from public.consultations where id = new.consultation_id and pet_id = new.pet_id) then
    raise exception 'That consultation is for another pet';
  end if;
  return new;
end;
$$;
create trigger vaccinations_check before insert or update on public.vaccinations
  for each row execute function public.check_record_consultation();
create trigger lab_results_check before insert or update on public.lab_results
  for each row execute function public.check_record_consultation();
create trigger pet_medications_consultation_check before insert or update of consultation_id on public.pet_medications
  for each row execute function public.check_record_consultation();

-- Tell the owner when a consultation is finalised.
create function public.notify_consultation_final()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pet public.pets;
begin
  if new.status = 'final' and (tg_op = 'INSERT' or old.status <> 'final') then
    select * into v_pet from public.pets where id = new.pet_id;
    perform public.notify_customer(v_pet.customer_id,
      v_pet.name || '’s visit summary is ready',
      coalesce('Diagnosis: ' || left(new.diagnosis, 120), 'See the notes from the vet.'),
      '/account/pets/' || v_pet.id);
    perform public.log_event(new.clinic_id, 'consultation.finalised', 'consultation', new.id::text,
      jsonb_build_object('pet_id', new.pet_id));
  end if;
  return new;
end;
$$;
create trigger consultations_notify after insert or update of status on public.consultations
  for each row execute function public.notify_consultation_final();

-- =====================================================================
-- BILLING
-- =====================================================================
create type public.charge_kind as enum ('consultation', 'treatment', 'medicine', 'service', 'other');

-- Billing details per clinic, printed on its invoices and receipts.
alter table public.clinics
  add column invoice_prefix text not null default 'INV' check (invoice_prefix ~ '^[A-Z0-9]{2,8}$'),
  add column receipt_prefix text not null default 'OR' check (receipt_prefix ~ '^[A-Z0-9]{2,8}$'),
  add column tin            text check (tin is null or length(tin) <= 30),
  add column invoice_footer text check (invoice_footer is null or length(invoice_footer) <= 500);

create table public.clinic_counters (
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  prefix     text not null,
  year       int not null,
  last_value int not null default 0,
  primary key (clinic_id, prefix, year)
);

create function public.next_clinic_number(p_clinic_id uuid, p_prefix text, p_date date)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_year int := extract(year from p_date)::int;
  v_next int;
begin
  insert into public.clinic_counters (clinic_id, prefix, year, last_value)
  values (p_clinic_id, p_prefix, v_year, 1)
  on conflict (clinic_id, prefix, year)
  do update set last_value = public.clinic_counters.last_value + 1
  returning last_value into v_next;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_next::text, 5, '0'));
end;
$$;

create table public.clinic_invoices (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics (id) on delete restrict,
  customer_id      uuid not null,
  pet_id           uuid references public.pets (id) on delete set null,
  consultation_id  uuid references public.consultations (id) on delete set null,
  number           text not null,
  issue_date       date not null,
  due_date         date not null,
  discount         numeric(12, 2) not null default 0 check (discount >= 0),
  discount_note    text check (discount_note is null or length(discount_note) <= 120),
  notes            text check (notes is null or length(notes) <= 1000),
  bill_to_name     text not null,
  status           text not null default 'issued' check (status in ('issued', 'void')),
  void_reason      text,
  voided_at        timestamptz,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (customer_id, clinic_id) references public.customers (id, clinic_id) on delete restrict,
  unique (clinic_id, number),
  check (due_date >= issue_date)
);
create index clinic_invoices_customer_idx on public.clinic_invoices (customer_id, issue_date desc);
create index clinic_invoices_clinic_idx on public.clinic_invoices (clinic_id, issue_date desc);

create table public.clinic_invoice_items (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.clinic_invoices (id) on delete cascade,
  clinic_id   uuid not null,
  position    int not null,
  kind        public.charge_kind not null,
  description text not null check (length(trim(description)) between 1 and 200),
  quantity    numeric(10, 2) not null check (quantity > 0),
  unit_price  numeric(12, 2) not null check (unit_price >= 0),
  amount      numeric(12, 2) generated always as (round(quantity * unit_price, 2)) stored
);
create index clinic_invoice_items_invoice_idx on public.clinic_invoice_items (invoice_id, position);

create table public.clinic_payments (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.clinic_invoices (id) on delete restrict,
  clinic_id       uuid not null,
  receipt_number  text not null,
  amount          numeric(12, 2) not null check (amount > 0),
  method          public.payment_method not null,
  reference       text check (reference is null or length(reference) <= 80),
  paid_on         date not null,
  received_by     uuid references public.profiles (id) on delete set null,
  voided_at       timestamptz,
  void_reason     text,
  created_at      timestamptz not null default now(),
  unique (clinic_id, receipt_number)
);
create index clinic_payments_invoice_idx on public.clinic_payments (invoice_id);
create index clinic_payments_clinic_idx on public.clinic_payments (clinic_id, paid_on);

create view public.clinic_invoice_balances
with (security_invoker = true) as
select
  i.id, i.clinic_id, i.customer_id, i.pet_id, i.number, i.issue_date, i.due_date, i.status, i.bill_to_name,
  coalesce(t.subtotal, 0)                                          as subtotal,
  least(i.discount, coalesce(t.subtotal, 0))                       as discount,
  coalesce(t.subtotal, 0) - least(i.discount, coalesce(t.subtotal, 0)) as total,
  coalesce(p.paid, 0)                                              as paid,
  case when i.status = 'void' then 0
       else coalesce(t.subtotal, 0) - least(i.discount, coalesce(t.subtotal, 0)) - coalesce(p.paid, 0) end as balance,
  p.last_paid_on,
  case
    when i.status = 'void' then 'void'
    when coalesce(p.paid, 0) >= coalesce(t.subtotal, 0) - least(i.discount, coalesce(t.subtotal, 0)) then 'paid'
    when i.due_date < public.clinic_now_date(i.clinic_id) then 'overdue'
    when coalesce(p.paid, 0) > 0 then 'partial'
    else 'unpaid'
  end as payment_status
from public.clinic_invoices i
left join lateral (select sum(it.amount) as subtotal from public.clinic_invoice_items it where it.invoice_id = i.id) t on true
left join lateral (
  select sum(cp.amount) as paid, max(cp.paid_on) as last_paid_on
  from public.clinic_payments cp where cp.invoice_id = i.id and cp.voided_at is null
) p on true;

-- Front desk, vets, admins and owners bill; assistants don't.
create function public.can_bill(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_clinic_role(p_clinic_id, array['owner', 'admin', 'veterinarian', 'receptionist']::public.clinic_role[]);
$$;

-- Create an invoice with its lines. p_items: [{kind, description, quantity, unit_price}]
create function public.create_clinic_invoice(
  p_clinic_id uuid, p_customer_id uuid, p_items jsonb,
  p_pet_id uuid default null, p_consultation_id uuid default null,
  p_discount numeric default 0, p_discount_note text default null,
  p_notes text default null, p_due_days int default 0
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  cu      public.customers;
  v_clinic public.clinics;
  v_today date;
  v_id    uuid;
  v_no    text;
  v_sub   numeric;
begin
  if not public.can_bill(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_clinic from public.clinics where id = p_clinic_id;
  select * into cu from public.customers where id = p_customer_id and clinic_id = p_clinic_id;
  if cu.id is null then raise exception 'Client not found'; end if;
  if p_pet_id is not null and not exists (select 1 from public.pets where id = p_pet_id and customer_id = cu.id) then
    raise exception 'That pet belongs to another client';
  end if;
  if p_consultation_id is not null and not exists (
       select 1 from public.consultations c join public.pets p on p.id = c.pet_id
       where c.id = p_consultation_id and p.customer_id = cu.id) then
    raise exception 'That consultation is for another client';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one charge';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Too many lines on one invoice'; end if;
  if coalesce(p_discount, 0) < 0 then raise exception 'The discount cannot be negative'; end if;
  if coalesce(p_due_days, 0) not between 0 and 90 then raise exception 'Choose a due date within 90 days'; end if;

  v_today := public.clinic_now_date(p_clinic_id);
  v_no := public.next_clinic_number(p_clinic_id, v_clinic.invoice_prefix, v_today);

  insert into public.clinic_invoices (clinic_id, customer_id, pet_id, consultation_id, number, issue_date, due_date,
                                      discount, discount_note, notes, bill_to_name, created_by)
  values (p_clinic_id, cu.id, p_pet_id, p_consultation_id, v_no, v_today, v_today + coalesce(p_due_days, 0),
          round(coalesce(p_discount, 0), 2), nullif(trim(p_discount_note), ''), nullif(trim(p_notes), ''), cu.full_name, auth.uid())
  returning id into v_id;

  insert into public.clinic_invoice_items (invoice_id, clinic_id, position, kind, description, quantity, unit_price)
  select v_id, p_clinic_id, x.ord::int, (x.item->>'kind')::public.charge_kind, trim(x.item->>'description'),
         (x.item->>'quantity')::numeric, round((x.item->>'unit_price')::numeric, 2)
  from jsonb_array_elements(p_items) with ordinality as x(item, ord);

  select coalesce(sum(amount), 0) into v_sub from public.clinic_invoice_items where invoice_id = v_id;
  if round(coalesce(p_discount, 0), 2) > v_sub then raise exception 'The discount is more than the charges'; end if;

  perform public.notify_customer(cu.id, 'New invoice ' || v_no,
    'Total ' || to_char(v_sub - round(coalesce(p_discount, 0), 2), 'FM999,999,990.00') || ' pesos.',
    '/account/invoices/' || v_id);
  perform public.log_event(p_clinic_id, 'clinic_invoice.created', 'clinic_invoice', v_id::text,
    jsonb_build_object('number', v_no, 'customer_id', cu.id));
  return v_id;
end;
$$;

create function public.record_clinic_payment(
  p_invoice_id uuid, p_amount numeric, p_method public.payment_method,
  p_reference text default null, p_paid_on date default null
)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  inv       public.clinic_invoices;
  b         record;
  v_paid_on date;
  v_receipt text;
begin
  select * into inv from public.clinic_invoices where id = p_invoice_id for update;
  if inv.id is null or not public.can_bill(inv.clinic_id) then raise exception 'Invoice not found' using errcode = '42501'; end if;
  if inv.status = 'void' then raise exception 'This invoice is void'; end if;
  v_paid_on := coalesce(p_paid_on, public.clinic_now_date(inv.clinic_id));
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if v_paid_on > public.clinic_now_date(inv.clinic_id) then raise exception 'The payment date cannot be in the future'; end if;
  if v_paid_on < inv.issue_date then raise exception 'The payment date is before the invoice date'; end if;
  select balance into b from public.clinic_invoice_balances where id = inv.id;
  if round(p_amount, 2) > b.balance then
    raise exception 'The amount is more than the balance of %', to_char(b.balance, 'FM999,999,990.00');
  end if;

  v_receipt := public.next_clinic_number(inv.clinic_id, (select receipt_prefix from public.clinics where id = inv.clinic_id), v_paid_on);
  insert into public.clinic_payments (invoice_id, clinic_id, receipt_number, amount, method, reference, paid_on, received_by)
  values (inv.id, inv.clinic_id, v_receipt, round(p_amount, 2), p_method, nullif(trim(p_reference), ''), v_paid_on, auth.uid());

  perform public.notify_customer(inv.customer_id, 'Payment received: receipt ' || v_receipt,
    to_char(round(p_amount, 2), 'FM999,999,990.00') || ' pesos for invoice ' || inv.number || '. Thank you!',
    '/account/invoices/' || inv.id);
  perform public.log_event(inv.clinic_id, 'clinic_payment.recorded', 'clinic_invoice', inv.id::text,
    jsonb_build_object('invoice', inv.number, 'receipt', v_receipt, 'amount', round(p_amount, 2), 'method', p_method));
  return v_receipt;
end;
$$;

-- Corrections keep a record: void with a reason, never edit or delete.
create function public.void_clinic_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  pay public.clinic_payments;
begin
  select * into pay from public.clinic_payments where id = p_payment_id for update;
  if pay.id is null or not public.has_clinic_role(pay.clinic_id, array['owner', 'admin']::public.clinic_role[]) then
    raise exception 'Only the clinic owner or an admin can void a payment' using errcode = '42501';
  end if;
  if pay.voided_at is not null then raise exception 'This payment is already void'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update public.clinic_payments set voided_at = now(), void_reason = trim(p_reason) where id = pay.id;
  perform public.log_event(pay.clinic_id, 'clinic_payment.voided', 'clinic_invoice', pay.invoice_id::text,
    jsonb_build_object('receipt', pay.receipt_number, 'reason', trim(p_reason)));
end;
$$;

create function public.void_clinic_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  inv public.clinic_invoices;
begin
  select * into inv from public.clinic_invoices where id = p_invoice_id for update;
  if inv.id is null or not public.has_clinic_role(inv.clinic_id, array['owner', 'admin']::public.clinic_role[]) then
    raise exception 'Only the clinic owner or an admin can void an invoice' using errcode = '42501';
  end if;
  if inv.status = 'void' then raise exception 'This invoice is already void'; end if;
  if exists (select 1 from public.clinic_payments where invoice_id = inv.id and voided_at is null) then
    raise exception 'Void its payments first';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update public.clinic_invoices set status = 'void', voided_at = now(), void_reason = trim(p_reason) where id = inv.id;
  perform public.log_event(inv.clinic_id, 'clinic_invoice.voided', 'clinic_invoice', inv.id::text,
    jsonb_build_object('number', inv.number, 'reason', trim(p_reason)));
end;
$$;

-- What a pet owner sees of their clinic's billing details (name, address, TIN, footer).
create function public.clinic_billing_header(p_clinic_id uuid)
returns table (name text, address text, phone text, email text, tin text, invoice_footer text)
language sql stable security definer
set search_path = ''
as $$
  select c.name, c.address, c.phone, c.email, c.tin, c.invoice_footer
  from public.clinics c
  where c.id = p_clinic_id
    and (public.is_clinic_member(c.id) or public.my_customer_id(c.id) is not null);
$$;

-- =====================================================================
-- FILES (lab results): private bucket, path <clinic_id>/<pet_id>/<file>
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('clinic-files', 'clinic-files', false, 10485760)
on conflict (id) do nothing;

create policy "clinic-files: read" on storage.objects
  for select to authenticated using (
    bucket_id = 'clinic-files' and (
      public.is_clinic_member(((storage.foldername(name))[1])::uuid)
      or public.is_my_pet(((storage.foldername(name))[2])::uuid)
    )
  );
create policy "clinic-files: vets upload" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'clinic-files'
    and public.can_record_health(((storage.foldername(name))[1])::uuid)
    and exists (select 1 from public.pets p where p.id = ((storage.foldername(objects.name))[2])::uuid
                and p.clinic_id = ((storage.foldername(objects.name))[1])::uuid)
  );
create policy "clinic-files: vets delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'clinic-files' and public.can_record_health(((storage.foldername(name))[1])::uuid)
  );

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.consultations        enable row level security;
alter table public.vaccinations         enable row level security;
alter table public.lab_results          enable row level security;
alter table public.clinic_counters      enable row level security;
alter table public.clinic_invoices      enable row level security;
alter table public.clinic_invoice_items enable row level security;
alter table public.clinic_payments      enable row level security;

-- Staff see all; owners see only finalised consultations of their own pets.
create policy "consultations: read" on public.consultations
  for select to authenticated using (
    public.is_clinic_member(clinic_id) or (status = 'final' and public.is_my_pet(pet_id))
  );
create policy "consultations: vets add" on public.consultations
  for insert to authenticated with check (public.can_record_health(clinic_id));
create policy "consultations: vets edit" on public.consultations
  for update to authenticated using (public.can_record_health(clinic_id)) with check (public.can_record_health(clinic_id));
create policy "consultations: vets delete drafts" on public.consultations
  for delete to authenticated using (public.can_record_health(clinic_id) and status = 'draft');

create policy "vaccinations: read" on public.vaccinations
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_pet(pet_id));
create policy "vaccinations: vets add" on public.vaccinations
  for insert to authenticated with check (public.can_record_health(clinic_id));
create policy "vaccinations: vets edit" on public.vaccinations
  for update to authenticated using (public.can_record_health(clinic_id)) with check (public.can_record_health(clinic_id));
create policy "vaccinations: vets delete" on public.vaccinations
  for delete to authenticated using (public.can_record_health(clinic_id));

create policy "lab_results: read" on public.lab_results
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_pet(pet_id));
create policy "lab_results: vets add" on public.lab_results
  for insert to authenticated with check (public.can_record_health(clinic_id));
create policy "lab_results: vets edit" on public.lab_results
  for update to authenticated using (public.can_record_health(clinic_id)) with check (public.can_record_health(clinic_id));
create policy "lab_results: vets delete" on public.lab_results
  for delete to authenticated using (public.can_record_health(clinic_id));

-- Billing: staff who bill (not assistants) and the client themselves.
create policy "clinic_invoices: read" on public.clinic_invoices
  for select to authenticated using (public.can_bill(clinic_id) or public.is_my_customer_record(customer_id));
create policy "clinic_invoice_items: read" on public.clinic_invoice_items
  for select to authenticated using (
    public.can_bill(clinic_id)
    or exists (select 1 from public.clinic_invoices i where i.id = invoice_id and public.is_my_customer_record(i.customer_id))
  );
create policy "clinic_payments: read" on public.clinic_payments
  for select to authenticated using (
    public.can_bill(clinic_id)
    or exists (select 1 from public.clinic_invoices i where i.id = invoice_id and public.is_my_customer_record(i.customer_id))
  );

-- Pet owners can see the names of the vets on their pets' records.
create policy "profiles: clients see record vets" on public.profiles
  for select to authenticated using (
    exists (select 1 from public.consultations c where c.vet_id = profiles.id and c.status = 'final' and public.is_my_pet(c.pet_id))
    or exists (select 1 from public.vaccinations v where v.given_by = profiles.id and public.is_my_pet(v.pet_id))
  );

-- =====================================================================
-- Grants
-- =====================================================================
revoke all on public.consultations, public.vaccinations, public.lab_results, public.clinic_counters,
              public.clinic_invoices, public.clinic_invoice_items, public.clinic_payments,
              public.clinic_invoice_balances
  from anon, authenticated;

grant select on public.consultations, public.vaccinations, public.lab_results,
                public.clinic_invoices, public.clinic_invoice_items, public.clinic_payments,
                public.clinic_invoice_balances
  to authenticated;

grant insert (clinic_id, pet_id, appointment_id, visit_date, reason, symptoms, observations, weight_kg, temperature_c,
              diagnosis, treatment_plan, follow_up_date, follow_up_note, status) on public.consultations to authenticated;
grant update (appointment_id, visit_date, reason, symptoms, observations, weight_kg, temperature_c,
              diagnosis, treatment_plan, follow_up_date, follow_up_note, status) on public.consultations to authenticated;
grant delete on public.consultations to authenticated;

grant insert (clinic_id, pet_id, consultation_id, vaccine, kind, given_on, next_due, batch_no, notes) on public.vaccinations to authenticated;
grant update (vaccine, kind, given_on, next_due, batch_no, notes) on public.vaccinations to authenticated;
grant delete on public.vaccinations to authenticated;

grant insert (clinic_id, pet_id, consultation_id, test_name, taken_on, result, file_path, file_name) on public.lab_results to authenticated;
grant update (test_name, taken_on, result, file_path, file_name) on public.lab_results to authenticated;
grant delete on public.lab_results to authenticated;

grant insert (consultation_id) on public.pet_medications to authenticated;
grant update (consultation_id) on public.pet_medications to authenticated;

-- Billing details are edited by clinic owners and admins in Clinic settings.
grant update (invoice_prefix, receipt_prefix, tin, invoice_footer) on public.clinics to authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public.next_clinic_number(uuid, text, date) from authenticated;
grant execute on function
  public.can_bill(uuid),
  public.create_clinic_invoice(uuid, uuid, jsonb, uuid, uuid, numeric, text, text, int),
  public.record_clinic_payment(uuid, numeric, public.payment_method, text, date),
  public.void_clinic_payment(uuid, text),
  public.void_clinic_invoice(uuid, text),
  public.clinic_billing_header(uuid)
  to authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
