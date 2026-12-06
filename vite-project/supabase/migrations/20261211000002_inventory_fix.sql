-- =====================================================================
-- VETFLOW · Inventory fix
--
-- An invoice line typed by hand (not picked from "Add from stock") is
-- linked to inventory when its description matches an item's name, so it
-- is taken from stock too.
--
-- Run once, after 20261211000001_inventory.sql.
-- =====================================================================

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

  -- A line typed by hand whose description is an inventory item's name is that item.
  update public.clinic_invoice_items ci
     set item_id = ii.id
    from public.inventory_items ii
   where ci.invoice_id = v_id and ci.item_id is null
     and ii.clinic_id = p_clinic_id and ii.is_active
     and lower(trim(ii.name)) = lower(trim(ci.description));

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

grant execute on function public.create_clinic_invoice(uuid, uuid, jsonb, uuid, uuid, numeric, text, text, int) to authenticated;
