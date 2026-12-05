-- =====================================================================
-- VETFLOW · Phase 1 · Platform foundation
--
-- Accounts, clinic workspaces, staff membership and roles, subscriptions
-- and the audit log. Every clinic-owned table added in later phases
-- follows the same rule: it carries clinic_id, and Row Level Security
-- uses the helper functions below to keep each clinic's data private.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.clinic_role as enum
  ('owner', 'admin', 'veterinarian', 'receptionist', 'assistant');

create type public.clinic_status as enum
  ('setup', 'active', 'suspended', 'cancelled');

create type public.subscription_status as enum
  ('trial', 'active', 'past_due', 'suspended', 'cancelled');

-- ---------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

-- One row per signed-up person (staff, pet owner or platform admin).
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (length(full_name) <= 120),
  email       text,
  phone       text check (phone is null or length(phone) <= 40),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- VETFLOW operators (you). Rows are added with SQL only, never by the app.
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- One row per subscribing clinic: its private workspace.
create table public.clinics (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 2 and 120),
  slug        text not null unique
              check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  email       text,
  phone       text,
  address     text,
  timezone    text not null default 'Asia/Manila',
  currency    text not null default 'PHP',
  status      public.clinic_status not null default 'setup',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Which staff accounts belong to which clinic, and in what role.
create table public.clinic_members (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.clinic_role not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (clinic_id, user_id)
);
create index clinic_members_user_idx on public.clinic_members (user_id);

-- One subscription per clinic. Managed by platform admins only.
create table public.subscriptions (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null unique references public.clinics (id) on delete cascade,
  plan                text not null default 'standard',
  setup_fee           numeric(10, 2) not null default 25000 check (setup_fee >= 0),
  monthly_fee         numeric(10, 2) not null default 3500  check (monthly_fee >= 0),
  status              public.subscription_status not null default 'trial',
  current_period_end  date,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- Append-only record of important actions. Written only through log_event().
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  clinic_id    uuid references public.clinics (id) on delete set null,
  actor_id     uuid references auth.users (id) on delete set null,
  action       text not null,
  entity_type  text,
  entity_id    text,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index audit_logs_clinic_idx on public.audit_logs (clinic_id, created_at desc);

create trigger profiles_updated_at       before update on public.profiles       for each row execute function public.set_updated_at();
create trigger clinics_updated_at        before update on public.clinics        for each row execute function public.set_updated_at();
create trigger clinic_members_updated_at before update on public.clinic_members for each row execute function public.set_updated_at();
create trigger subscriptions_updated_at  before update on public.subscriptions  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Access helpers used by every RLS policy.
-- SECURITY DEFINER so policies can read membership without recursion;
-- each answers only about the signed-in user (auth.uid()).
-- ---------------------------------------------------------------------
create function public.is_platform_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins where user_id = auth.uid()
  );
$$;

-- The caller's role in a clinic, or null. A suspended or cancelled
-- clinic returns null, which closes its workspace to staff.
create function public.clinic_role_of(p_clinic_id uuid)
returns public.clinic_role
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from public.clinic_members m
  join public.clinics c on c.id = m.clinic_id
  where m.clinic_id = p_clinic_id
    and m.user_id = auth.uid()
    and m.is_active
    and c.status in ('setup', 'active');
$$;

create function public.is_clinic_member(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.clinic_role_of(p_clinic_id) is not null;
$$;

create function public.has_clinic_role(p_clinic_id uuid, p_roles public.clinic_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.clinic_role_of(p_clinic_id) = any (p_roles), false);
$$;

-- ---------------------------------------------------------------------
-- Audit log writer (the only way rows enter audit_logs)
-- ---------------------------------------------------------------------
create function public.log_event(
  p_clinic_id   uuid,
  p_action      text,
  p_entity_type text default null,
  p_entity_id   text default null,
  p_details     jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_clinic_id is not null
     and not public.is_clinic_member(p_clinic_id)
     and not public.is_platform_admin() then
    raise exception 'Not allowed to log events for this clinic'
      using errcode = '42501';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id, details)
  values (p_clinic_id, auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------
-- New sign-ups get a profile automatically
-- ---------------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    new.email,
    left(new.raw_user_meta_data ->> 'phone', 40)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Guard: a clinic always keeps at least one active owner
-- ---------------------------------------------------------------------
create function public.protect_last_owner()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  remaining int;
begin
  if old.role = 'owner' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'owner' or not new.is_active) then
    select count(*) into remaining
    from public.clinic_members
    where clinic_id = old.clinic_id
      and role = 'owner' and is_active
      and id <> old.id;
    if remaining = 0 and exists (select 1 from public.clinics where id = old.clinic_id) then
      raise exception 'A clinic must keep at least one active owner';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger clinic_members_keep_owner
  before update or delete on public.clinic_members
  for each row execute function public.protect_last_owner();

-- ---------------------------------------------------------------------
-- App functions (called with supabase.rpc)
-- ---------------------------------------------------------------------

-- Platform admin: create a clinic workspace for an owner who has signed up.
create function public.create_clinic(p_name text, p_slug text, p_owner_email text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_owner  uuid;
  v_clinic uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Only VETFLOW administrators can create clinics' using errcode = '42501';
  end if;

  select id into v_owner from auth.users where lower(email) = lower(trim(p_owner_email));
  if v_owner is null then
    raise exception 'No account found for %. Ask the clinic owner to sign up first.', p_owner_email;
  end if;

  insert into public.clinics (name, slug) values (trim(p_name), lower(trim(p_slug)))
  returning id into v_clinic;

  insert into public.clinic_members (clinic_id, user_id, role) values (v_clinic, v_owner, 'owner');
  insert into public.subscriptions (clinic_id) values (v_clinic);

  perform public.log_event(v_clinic, 'clinic.created', 'clinic', v_clinic::text,
                           jsonb_build_object('name', p_name, 'owner_email', p_owner_email));
  return v_clinic;
end;
$$;

-- Platform admin: activate, suspend or cancel a clinic.
create function public.set_clinic_status(p_clinic_id uuid, p_status public.clinic_status)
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
  perform public.log_event(p_clinic_id, 'clinic.status_changed', 'clinic', p_clinic_id::text,
                           jsonb_build_object('status', p_status));
end;
$$;

-- Clinic owner or admin: add a staff member who has signed up.
-- Admins can add vets, receptionists and assistants; only owners add admins or owners.
create function public.add_clinic_member(p_clinic_id uuid, p_email text, p_role public.clinic_role)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user   uuid;
  v_member uuid;
begin
  if not (public.has_clinic_role(p_clinic_id, array['owner']::public.clinic_role[])
          or (public.has_clinic_role(p_clinic_id, array['admin']::public.clinic_role[])
              and p_role not in ('owner', 'admin'))) then
    raise exception 'You are not allowed to add this role' using errcode = '42501';
  end if;

  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No account found for %. Ask them to sign up first.', p_email;
  end if;

  insert into public.clinic_members (clinic_id, user_id, role)
  values (p_clinic_id, v_user, p_role)
  on conflict (clinic_id, user_id) do update set role = excluded.role, is_active = true
  returning id into v_member;

  perform public.log_event(p_clinic_id, 'member.added', 'clinic_member', v_member::text,
                           jsonb_build_object('email', p_email, 'role', p_role));
  return v_member;
end;
$$;

-- The signed-in user's clinics, including suspended ones, so the app can
-- explain why a workspace is closed instead of showing an empty screen.
create function public.my_memberships()
returns table (clinic_id uuid, clinic_name text, clinic_slug text,
               clinic_status public.clinic_status, role public.clinic_role)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.slug, c.status, m.role
  from public.clinic_members m
  join public.clinics c on c.id = m.clinic_id
  where m.user_id = auth.uid() and m.is_active
  order by c.name;
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.platform_admins enable row level security;
alter table public.clinics         enable row level security;
alter table public.clinic_members  enable row level security;
alter table public.subscriptions   enable row level security;
alter table public.audit_logs      enable row level security;

-- profiles: yourself; owners and admins see their staff; platform admins see all.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = auth.uid());

create policy "profiles: clinic managers read staff" on public.profiles
  for select to authenticated using (
    exists (
      select 1 from public.clinic_members m
      where m.user_id = profiles.id
        and public.has_clinic_role(m.clinic_id, array['owner', 'admin']::public.clinic_role[])
    )
  );

create policy "profiles: platform admins read" on public.profiles
  for select to authenticated using (public.is_platform_admin());

create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- platform_admins: you can only check your own row.
create policy "platform_admins: read own" on public.platform_admins
  for select to authenticated using (user_id = auth.uid());

-- clinics: members of an open clinic, and platform admins.
create policy "clinics: members read" on public.clinics
  for select to authenticated using (public.is_clinic_member(id) or public.is_platform_admin());

create policy "clinics: owners and admins update details" on public.clinics
  for update to authenticated
  using (public.has_clinic_role(id, array['owner', 'admin']::public.clinic_role[]))
  with check (public.has_clinic_role(id, array['owner', 'admin']::public.clinic_role[]));

-- clinic_members: colleagues see each other; owners manage everyone,
-- admins manage everyone except owners and admins.
create policy "clinic_members: read" on public.clinic_members
  for select to authenticated using (
    user_id = auth.uid() or public.is_clinic_member(clinic_id) or public.is_platform_admin()
  );

create policy "clinic_members: managers update" on public.clinic_members
  for update to authenticated
  using (
    public.has_clinic_role(clinic_id, array['owner']::public.clinic_role[])
    or (public.has_clinic_role(clinic_id, array['admin']::public.clinic_role[]) and role not in ('owner', 'admin'))
  )
  with check (
    public.has_clinic_role(clinic_id, array['owner']::public.clinic_role[])
    or (public.has_clinic_role(clinic_id, array['admin']::public.clinic_role[]) and role not in ('owner', 'admin'))
  );

create policy "clinic_members: managers delete" on public.clinic_members
  for delete to authenticated using (
    public.has_clinic_role(clinic_id, array['owner']::public.clinic_role[])
    or (public.has_clinic_role(clinic_id, array['admin']::public.clinic_role[]) and role not in ('owner', 'admin'))
  );

-- subscriptions: clinic owners and admins read theirs; platform admins manage all.
create policy "subscriptions: clinic managers read" on public.subscriptions
  for select to authenticated using (
    public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[])
  );

create policy "subscriptions: platform admins manage" on public.subscriptions
  for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- audit_logs: read-only for clinic owners and admins, and platform admins.
create policy "audit_logs: read" on public.audit_logs
  for select to authenticated using (
    public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[])
    or public.is_platform_admin()
  );

-- ---------------------------------------------------------------------
-- Privileges. Nothing is open to signed-out visitors (anon).
-- Column-level grants stop users changing fields the app must not
-- touch, such as a clinic's status or a profile's email.
-- ---------------------------------------------------------------------
revoke all on public.profiles, public.platform_admins, public.clinics,
              public.clinic_members, public.subscriptions, public.audit_logs
  from anon, authenticated;

grant select on public.profiles, public.platform_admins, public.clinics,
                public.clinic_members, public.subscriptions, public.audit_logs
  to authenticated;

grant update (full_name, phone)                        on public.profiles       to authenticated;
grant update (name, email, phone, address, timezone)   on public.clinics        to authenticated;
grant update (role, is_active), delete                 on public.clinic_members to authenticated;
grant insert, update, delete                           on public.subscriptions  to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_platform_admin(),
  public.clinic_role_of(uuid),
  public.is_clinic_member(uuid),
  public.has_clinic_role(uuid, public.clinic_role[]),
  public.log_event(uuid, text, text, text, jsonb),
  public.create_clinic(text, text, text),
  public.set_clinic_status(uuid, public.clinic_status),
  public.add_clinic_member(uuid, text, public.clinic_role),
  public.my_memberships()
  to authenticated;
