-- =====================================================================
-- VETFLOW · Inventory
--
-- Medicines, vaccines and supplies, kept in batches with expiry dates.
-- Stock comes in through purchases from suppliers and goes out when it
-- is used or billed (earliest expiry first, never an expired batch).
-- Putting an inventory item on a client invoice takes it from stock;
-- voiding the invoice puts it back. Every change is a movement on record.
--
-- Run once, after 20261210000001_reminders.sql.
-- =====================================================================

create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete cascade,
  name            text not null check (length(trim(name)) between 1 and 120),
  contact_person  text check (contact_person is null or length(contact_person) <= 120),
  phone           text check (phone is null or length(phone) <= 40),
  email           text check (email is null or length(email) <= 200),
  address         text check (address is null or length(address) <= 300),
  notes           text check (notes is null or length(notes) <= 500),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (id, clinic_id)
);

create table public.inventory_items (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics (id) on delete cascade,
  name           text not null check (length(trim(name)) between 1 and 120),
  category       text not null default 'medicine' check (category in ('medicine', 'vaccine', 'supply', 'food', 'other')),
  unit           text not null default 'piece' check (length(trim(unit)) between 1 and 20),
  sku            text check (sku is null or length(sku) <= 40),
  sell_price     numeric(12, 2) check (sell_price is null or sell_price >= 0),
  reorder_level  numeric(12, 2) not null default 0 check (reorder_level >= 0),
  supplier_id    uuid,
  notes          text check (notes is null or length(notes) <= 500),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (supplier_id, clinic_id) references public.suppliers (id, clinic_id),
  unique (id, clinic_id)
);
create unique index inventory_items_name_idx on public.inventory_items (clinic_id, lower(name));
create trigger inventory_items_updated_at before update on public.inventory_items for each row execute function public.set_updated_at();

create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics (id) on delete cascade,
  supplier_id   uuid,
  reference     text check (reference is null or length(reference) <= 60),
  purchased_on  date not null,
  notes         text check (notes is null or length(notes) <= 500),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (supplier_id, clinic_id) references public.suppliers (id, clinic_id)
);
create index purchases_clinic_idx on public.purchases (clinic_id, purchased_on desc);

create table public.stock_batches (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null,
  item_id            uuid not null,
  purchase_id        uuid references public.purchases (id) on delete set null,
  batch_no           text check (batch_no is null or length(batch_no) <= 60),
  expiry_date        date,
  quantity_received  numeric(12, 2) not null check (quantity_received >= 0),
  quantity_left      numeric(12, 2) not null check (quantity_left >= 0),
  cost_price         numeric(12, 2) check (cost_price is null or cost_price >= 0),
  received_on        date not null,
  created_at         timestamptz not null default now(),
  foreign key (item_id, clinic_id) references public.inventory_items (id, clinic_id) on delete cascade
);
create index stock_batches_item_idx on public.stock_batches (item_id, expiry_date nulls last);

create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null,
  item_id     uuid not null,
  batch_id    uuid references public.stock_batches (id) on delete set null,
  kind        text not null check (kind in ('in', 'out', 'billed', 'returned', 'adjusted', 'expired')),
  quantity    numeric(12, 2) not null check (quantity <> 0),   -- + into stock, − out of stock
  reason      text check (reason is null or length(reason) <= 300),
  invoice_id  uuid references public.clinic_invoices (id) on delete set null,
  purchase_id uuid references public.purchases (id) on delete set null,
  pet_id      uuid references public.pets (id) on delete set null,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (item_id, clinic_id) references public.inventory_items (id, clinic_id) on delete cascade
);
create index stock_movements_item_idx on public.stock_movements (item_id, created_at desc);
create index stock_movements_invoice_idx on public.stock_movements (invoice_id);

-- Invoice lines can come from inventory.
alter table public.clinic_invoice_items add column item_id uuid references public.inventory_items (id) on delete set null;

-- Stock on hand per item, with the alerts the clinic cares about.
create view public.inventory_levels
with (security_invoker = true) as
select
  i.id, i.clinic_id, i.name, i.category, i.unit, i.sku, i.sell_price, i.reorder_level, i.supplier_id, i.is_active,
  coalesce(b.on_hand, 0)      as on_hand,
  coalesce(b.usable, 0)       as usable,
  coalesce(b.expired, 0)      as expired,
  b.next_expiry,
  coalesce(b.usable, 0) <= i.reorder_level and i.is_active as low_stock,
  b.next_expiry is not null and b.next_expiry <= public.clinic_now_date(i.clinic_id) + 60 as expiring_soon
from public.inventory_items i
left join lateral (
  select sum(sb.quantity_left) as on_hand,
         sum(sb.quantity_left) filter (where sb.expiry_date is null or sb.expiry_date >= public.clinic_now_date(i.clinic_id)) as usable,
         sum(sb.quantity_left) filter (where sb.expiry_date < public.clinic_now_date(i.clinic_id)) as expired,
         min(sb.expiry_date) filter (where sb.quantity_left > 0 and sb.expiry_date >= public.clinic_now_date(i.clinic_id)) as next_expiry
  from public.stock_batches sb where sb.item_id = i.id
) b on true;

-- ---------------------------------------------------------------------
-- Who: every staff member can see stock, receive deliveries and record
-- use. Owners, admins and vets add and edit items; owners and admins
-- correct counts and write off stock.
-- ---------------------------------------------------------------------
create function public.can_manage_items(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_clinic_role(p_clinic_id, array['owner', 'admin', 'veterinarian']::public.clinic_role[]);
$$;

-- Take stock out, earliest expiry first, skipping expired batches.
-- Internal: called by the functions below after their own checks.
create function public.take_stock(
  p_item_id uuid, p_quantity numeric, p_kind text, p_reason text,
  p_invoice_id uuid default null, p_pet_id uuid default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  it      public.inventory_items;
  v_today date;
  v_left  numeric := round(p_quantity, 2);
  b       record;
  v_take  numeric;
begin
  select * into it from public.inventory_items where id = p_item_id for update;
  v_today := public.clinic_now_date(it.clinic_id);
  if v_left <= 0 then raise exception 'Enter a quantity greater than zero'; end if;
  if (select coalesce(sum(quantity_left), 0) from public.stock_batches
      where item_id = it.id and (expiry_date is null or expiry_date >= v_today)) < v_left then
    raise exception 'Not enough % in stock (% % available)', it.name,
      (select to_char(coalesce(sum(quantity_left), 0), 'FM999,990.##') from public.stock_batches
       where item_id = it.id and (expiry_date is null or expiry_date >= v_today)), it.unit;
  end if;
  for b in select id, quantity_left from public.stock_batches
           where item_id = it.id and quantity_left > 0 and (expiry_date is null or expiry_date >= v_today)
           order by expiry_date nulls last, received_on, created_at
           for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    update public.stock_batches set quantity_left = quantity_left - v_take where id = b.id;
    insert into public.stock_movements (clinic_id, item_id, batch_id, kind, quantity, reason, invoice_id, pet_id, created_by)
    values (it.clinic_id, it.id, b.id, p_kind, -v_take, nullif(trim(p_reason), ''), p_invoice_id, p_pet_id, auth.uid());
    v_left := v_left - v_take;
  end loop;
end;
$$;

-- Receive a delivery. p_lines: [{item_id, quantity, cost_price, batch_no, expiry_date}]
create function public.receive_stock(
  p_clinic_id uuid, p_lines jsonb, p_supplier_id uuid default null,
  p_reference text default null, p_received_on date default null, p_notes text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_date  date := coalesce(p_received_on, public.clinic_now_date(p_clinic_id));
  l       jsonb;
  v_batch uuid;
  v_item  uuid;
  v_qty   numeric;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  if jsonb_array_length(p_lines) > 100 then raise exception 'Too many lines'; end if;
  if v_date > public.clinic_now_date(p_clinic_id) then raise exception 'The date received cannot be in the future'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id and clinic_id = p_clinic_id) then
    raise exception 'Supplier not found';
  end if;

  insert into public.purchases (clinic_id, supplier_id, reference, purchased_on, notes, created_by)
  values (p_clinic_id, p_supplier_id, nullif(trim(p_reference), ''), v_date, nullif(trim(p_notes), ''), auth.uid())
  returning id into v_id;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_item := (l->>'item_id')::uuid;
    v_qty  := round((l->>'quantity')::numeric, 2);
    if not exists (select 1 from public.inventory_items where id = v_item and clinic_id = p_clinic_id) then raise exception 'Item not found'; end if;
    if v_qty is null or v_qty <= 0 then raise exception 'Every line needs a quantity greater than zero'; end if;
    if nullif(l->>'expiry_date', '') is not null and (l->>'expiry_date')::date < v_date then
      raise exception 'An expiry date is before the date received';
    end if;
    insert into public.stock_batches (clinic_id, item_id, purchase_id, batch_no, expiry_date, quantity_received, quantity_left, cost_price, received_on)
    values (p_clinic_id, v_item, v_id, nullif(trim(l->>'batch_no'), ''), nullif(l->>'expiry_date', '')::date, v_qty, v_qty,
            nullif(l->>'cost_price', '')::numeric, v_date)
    returning id into v_batch;
    insert into public.stock_movements (clinic_id, item_id, batch_id, kind, quantity, purchase_id, created_by)
    values (p_clinic_id, v_item, v_batch, 'in', v_qty, v_id, auth.uid());
  end loop;

  perform public.log_event(p_clinic_id, 'stock.received', 'purchase', v_id::text, jsonb_build_object('lines', jsonb_array_length(p_lines)));
  return v_id;
end;
$$;

-- Record stock used (treatment, in-clinic use, damaged…).
create function public.use_stock(p_item_id uuid, p_quantity numeric, p_reason text, p_pet_id uuid default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  it public.inventory_items;
begin
  select * into it from public.inventory_items where id = p_item_id;
  if it.id is null or not public.is_clinic_member(it.clinic_id) then raise exception 'Item not found' using errcode = '42501'; end if;
  if p_pet_id is not null and not exists (select 1 from public.pets where id = p_pet_id and clinic_id = it.clinic_id) then
    raise exception 'Pet not found';
  end if;
  perform public.take_stock(it.id, p_quantity, 'out', coalesce(nullif(trim(p_reason), ''), 'Used'), null, p_pet_id);
end;
$$;

-- Correct the count after a stock take: p_counted is what is physically there (usable stock).
create function public.adjust_stock(p_item_id uuid, p_counted numeric, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  it       public.inventory_items;
  v_usable numeric;
  v_diff   numeric;
  v_batch  uuid;
begin
  select * into it from public.inventory_items where id = p_item_id;
  if it.id is null or not public.has_clinic_role(it.clinic_id, array['owner', 'admin']::public.clinic_role[]) then
    raise exception 'Only the clinic owner or an admin can correct stock counts' using errcode = '42501';
  end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the count (0 or more)'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  select usable into v_usable from public.inventory_levels where id = it.id;
  v_diff := round(p_counted, 2) - v_usable;
  if v_diff = 0 then return; end if;
  if v_diff < 0 then
    perform public.take_stock(it.id, -v_diff, 'adjusted', p_reason);
  else
    insert into public.stock_batches (clinic_id, item_id, quantity_received, quantity_left, received_on)
    values (it.clinic_id, it.id, v_diff, v_diff, public.clinic_now_date(it.clinic_id)) returning id into v_batch;
    insert into public.stock_movements (clinic_id, item_id, batch_id, kind, quantity, reason, created_by)
    values (it.clinic_id, it.id, v_batch, 'adjusted', v_diff, trim(p_reason), auth.uid());
  end if;
  perform public.log_event(it.clinic_id, 'stock.adjusted', 'inventory_item', it.id::text, jsonb_build_object('change', v_diff, 'reason', trim(p_reason)));
end;
$$;

-- Remove expired stock of an item from the shelf count.
create function public.write_off_expired(p_item_id uuid)
returns numeric
language plpgsql security definer
set search_path = ''
as $$
declare
  it      public.inventory_items;
  b       record;
  v_total numeric := 0;
begin
  select * into it from public.inventory_items where id = p_item_id;
  if it.id is null or not public.has_clinic_role(it.clinic_id, array['owner', 'admin', 'veterinarian']::public.clinic_role[]) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for b in select id, quantity_left from public.stock_batches
           where item_id = it.id and quantity_left > 0 and expiry_date < public.clinic_now_date(it.clinic_id) for update
  loop
    update public.stock_batches set quantity_left = 0 where id = b.id;
    insert into public.stock_movements (clinic_id, item_id, batch_id, kind, quantity, reason, created_by)
    values (it.clinic_id, it.id, b.id, 'expired', -b.quantity_left, 'Expired, removed from stock', auth.uid());
    v_total := v_total + b.quantity_left;
  end loop;
  return v_total;
end;
$$;

-- ---------------------------------------------------------------------
-- Billing takes stock: replace create_clinic_invoice so lines with an
-- item_id come out of stock, and void_clinic_invoice puts them back.
-- ---------------------------------------------------------------------
create or replace function public.create_clinic_invoice(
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
  cu       public.customers;
  v_clinic public.clinics;
  v_today  date;
  v_id     uuid;
  v_no     text;
  v_sub    numeric;
  l        record;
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
  if exists (select 1 from jsonb_array_elements(p_items) x
             where nullif(x->>'item_id', '') is not null
               and not exists (select 1 from public.inventory_items i where i.id = (x->>'item_id')::uuid and i.clinic_id = p_clinic_id)) then
    raise exception 'Inventory item not found';
  end if;

  v_today := public.clinic_now_date(p_clinic_id);
  v_no := public.next_clinic_number(p_clinic_id, v_clinic.invoice_prefix, v_today);

  insert into public.clinic_invoices (clinic_id, customer_id, pet_id, consultation_id, number, issue_date, due_date,
                                      discount, discount_note, notes, bill_to_name, created_by)
  values (p_clinic_id, cu.id, p_pet_id, p_consultation_id, v_no, v_today, v_today + coalesce(p_due_days, 0),
          round(coalesce(p_discount, 0), 2), nullif(trim(p_discount_note), ''), nullif(trim(p_notes), ''), cu.full_name, auth.uid())
  returning id into v_id;

  insert into public.clinic_invoice_items (invoice_id, clinic_id, position, kind, description, quantity, unit_price, item_id)
  select v_id, p_clinic_id, x.ord::int, (x.item->>'kind')::public.charge_kind, trim(x.item->>'description'),
         (x.item->>'quantity')::numeric, round((x.item->>'unit_price')::numeric, 2), nullif(x.item->>'item_id', '')::uuid
  from jsonb_array_elements(p_items) with ordinality as x(item, ord);

  -- Take billed inventory out of stock (fails the whole invoice if there isn't enough).
  for l in select item_id, sum(quantity) as qty from public.clinic_invoice_items
           where invoice_id = v_id and item_id is not null group by item_id
  loop
    perform public.take_stock(l.item_id, l.qty, 'billed', 'Invoice ' || v_no, v_id, p_pet_id);
  end loop;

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

create or replace function public.void_clinic_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  inv public.clinic_invoices;
  m   record;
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

  -- Put billed stock back into the batches it came from.
  for m in select id, item_id, batch_id, quantity from public.stock_movements where invoice_id = inv.id and kind = 'billed' loop
    if m.batch_id is not null then
      update public.stock_batches set quantity_left = quantity_left + (-m.quantity) where id = m.batch_id;
    end if;
    insert into public.stock_movements (clinic_id, item_id, batch_id, kind, quantity, reason, invoice_id, created_by)
    values (inv.clinic_id, m.item_id, m.batch_id, 'returned', -m.quantity, 'Invoice ' || inv.number || ' voided', inv.id, auth.uid());
  end loop;

  perform public.log_event(inv.clinic_id, 'clinic_invoice.voided', 'clinic_invoice', inv.id::text,
    jsonb_build_object('number', inv.number, 'reason', trim(p_reason)));
end;
$$;

-- ---------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------
alter table public.suppliers        enable row level security;
alter table public.inventory_items  enable row level security;
alter table public.purchases        enable row level security;
alter table public.stock_batches    enable row level security;
alter table public.stock_movements  enable row level security;

create policy "suppliers: staff read" on public.suppliers for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "suppliers: managers add" on public.suppliers for insert to authenticated with check (public.can_manage_items(clinic_id));
create policy "suppliers: managers edit" on public.suppliers for update to authenticated using (public.can_manage_items(clinic_id)) with check (public.can_manage_items(clinic_id));

create policy "inventory_items: staff read" on public.inventory_items for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "inventory_items: managers add" on public.inventory_items for insert to authenticated with check (public.can_manage_items(clinic_id));
create policy "inventory_items: managers edit" on public.inventory_items for update to authenticated using (public.can_manage_items(clinic_id)) with check (public.can_manage_items(clinic_id));

create policy "purchases: staff read" on public.purchases for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "stock_batches: staff read" on public.stock_batches for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "stock_movements: staff read" on public.stock_movements for select to authenticated using (public.is_clinic_member(clinic_id));

revoke all on public.suppliers, public.inventory_items, public.purchases, public.stock_batches, public.stock_movements,
              public.inventory_levels from anon, authenticated;
grant select on public.suppliers, public.inventory_items, public.purchases, public.stock_batches, public.stock_movements,
                public.inventory_levels to authenticated;
grant insert (clinic_id, name, contact_person, phone, email, address, notes) on public.suppliers to authenticated;
grant update (name, contact_person, phone, email, address, notes, is_active) on public.suppliers to authenticated;
grant insert (clinic_id, name, category, unit, sku, sell_price, reorder_level, supplier_id, notes) on public.inventory_items to authenticated;
grant update (name, category, unit, sku, sell_price, reorder_level, supplier_id, notes, is_active) on public.inventory_items to authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public.take_stock(uuid, numeric, text, text, uuid, uuid) from authenticated;
grant execute on function
  public.can_manage_items(uuid),
  public.receive_stock(uuid, jsonb, uuid, text, date, text),
  public.use_stock(uuid, numeric, text, uuid),
  public.adjust_stock(uuid, numeric, text),
  public.write_off_expired(uuid),
  public.create_clinic_invoice(uuid, uuid, jsonb, uuid, uuid, numeric, text, text, int),
  public.void_clinic_invoice(uuid, text)
  to authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
