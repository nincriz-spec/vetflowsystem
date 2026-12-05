-- Run once in the Supabase SQL Editor, after you have signed up in the app.
-- Replace the email with your own. This is the only way to create a
-- VETFLOW Super Admin: the app itself can never grant this.

insert into public.platform_admins (user_id)
select id from auth.users where email = 'you@example.com'
on conflict do nothing;
