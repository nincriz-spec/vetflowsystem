-- TV waiting screen: pet of the day, tips and promos, and voice calling.
alter table public.clinics
  add column if not exists tv_spotlight_name    text check (tv_spotlight_name is null or length(tv_spotlight_name) <= 60),
  add column if not exists tv_spotlight_species text check (tv_spotlight_species is null or tv_spotlight_species in ('dog', 'cat', 'rabbit', 'bird', 'hamster', 'other')),
  add column if not exists tv_spotlight_message text check (tv_spotlight_message is null or length(tv_spotlight_message) <= 120),
  add column if not exists tv_tips              text check (tv_tips is null or length(tv_tips) <= 2000),
  add column if not exists tv_voice             boolean not null default true,
  add column if not exists tv_animations        boolean not null default true;

grant update (tv_spotlight_name, tv_spotlight_species, tv_spotlight_message, tv_tips, tv_voice, tv_animations)
  on public.clinics to authenticated;
