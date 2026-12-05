# VETFLOW

A veterinary clinic management platform: a clinic portal for staff, a pet owner portal for customers, and a Super Admin portal for the platform operator. Built with React + Vite and Supabase.

This is **Phase 1: project foundation**. It covers secure sign-in, the multi-clinic database with Row Level Security, clinic workspaces, staff roles and the four app areas.

## What works in Phase 1

| Area | Path | Who | What it does |
| --- | --- | --- | --- |
| Public home | `/` | Everyone | Placeholder home page; Phase 2 replaces it with the clinic website |
| Sign in | `/login`, `/register`, `/forgot-password` | Everyone | Log in, pet owner sign-up, password reset by email |
| Clinic portal | `/clinic` | Clinic staff | Dashboard, staff management, clinic settings |
| Pet owner portal | `/portal` | Pet owners | Home and profile (pets and bookings arrive in Phase 4) |
| Super Admin | `/admin` | You | Create clinic workspaces, activate or suspend them |
| Subscription billing | `/admin/billing`, `/admin/reports` | You | Invoice clinics, record their payments, issue receipts, track overdue balances, monthly reports and CSV export |
| Clinic subscription | `/clinic/subscription` | Clinic owners and admins | View and download the VETFLOW invoices and receipts you issued them |

After login, `/app` sends each person to the right portal automatically.

## Project structure

```
vetflow/
├── index.html
├── package.json
├── vite.config.js
├── vercel.json                 # lets page refreshes work on Vercel
├── .env.example                # copy to .env.local
├── public/icons/
├── src/
│   ├── main.jsx                # app entry
│   ├── App.jsx                 # all routes
│   ├── supabase.js             # Supabase client
│   ├── context/AuthContext.jsx # session, profile, roles, memberships
│   ├── components/             # ProtectedRoute, Logo, Icon, Loading
│   ├── layouts/                # Website, Auth, Clinic, Customer, Admin
│   ├── pages/
│   │   ├── website/  auth/  clinic/  customer/  admin/
│   ├── utils/format.js         # peso, dates, role labels
│   └── styles/global.css       # VETFLOW design tokens and components
└── supabase/
    ├── migrations/20261205000001_foundation.sql
    ├── migrations/20261206000001_platform_billing.sql
    └── snippets/make_me_platform_admin.sql
```

## Setup, step by step

### 1. Create the Supabase project
1. At [supabase.com](https://supabase.com), create a new project named **VETFLOW**. Choose the Singapore region (closest to the Philippines).
2. Open **SQL Editor**, paste the whole of `supabase/migrations/20261205000001_foundation.sql`, and run it.
   *(If you use the Supabase CLI instead: `supabase link`, then `supabase db push`.)*
3. Open **Authentication → URL Configuration**:
   - **Site URL:** your Vercel URL once you have one (for now `http://localhost:5173`).
   - **Redirect URLs:** add `http://localhost:5173/**`, your Codespaces URL followed by `/**`, and later your Vercel URL followed by `/**`.
4. Leave **Confirm email** on (Authentication → Sign In / Providers → Email).

### 2. Run the app (GitHub Codespaces or your computer)
```bash
npm install
cp .env.example .env.local     # then paste your values (Project Settings → API)
npm run dev
```
Open the forwarded port 5173. Use the **publishable** (or anon) key, never the secret / service_role key.

### 3. Make yourself the Super Admin
1. In the app, register an account with your own email and confirm it.
2. In Supabase SQL Editor, run `supabase/snippets/make_me_platform_admin.sql` with your email.
3. Log out and in again: you now land on `/admin`.

### 4. Create a test clinic
1. Register a second account for the test clinic owner (use fictional details).
2. As Super Admin, create a clinic with that owner's email.
3. Log in as the owner: you land on `/clinic`. Add staff from **Staff** (they register first).

### 5. Deploy to Vercel
1. Push the repository to GitHub and import it in Vercel. The Vite settings are detected automatically.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` under Environment Variables.
3. Add the Vercel URL to Supabase's Site URL and Redirect URLs.

## Your subscription billing (Super Admin)

| Page | What you do there |
| --- | --- |
| **Business details** | Your name, address and payment instructions (bank or GCash). Printed on every new invoice and receipt. |
| **Clinics → a clinic** | Its go-live date, monthly and setup fees, invoices, payment history and balance. Create an invoice here (setup fee in halves or in full, a month's subscription, or custom lines). |
| **Billing** | Every invoice. Create the month's subscription invoices for all active clinics in one click. Filter to see what's still to collect and what's overdue. |
| **An invoice** | Record a payment (amount, method, reference, date). VETFLOW issues the next receipt number and updates the status: Unpaid, Partially paid, Paid or Overdue. |
| **Reports** | Expected monthly income, outstanding and overdue amounts, payments for the last 12 months, and a summary for each clinic. Download as CSV for Excel. |

How it works:
- **Start dates:** setting a clinic to **Active** for the first time records today as its subscription start date. You can change the date on the clinic's page.
- **Numbering:** invoices are numbered `VS-2026-0001` and receipts `VR-2026-0001`. The numbers never repeat, and you can change the prefixes in Business details.
- **Overdue:** an invoice becomes **Overdue** automatically once its due date passes with a balance left. By default the due date is 7 days after the invoice date.
- **Corrections:** nothing is edited or deleted. A wrong receipt is **voided** with a reason, which puts its amount back on the balance. An invoice can be voided only when it has no active receipts.
- **Issued invoices don't change:** they keep the clinic's and your details as they were on the day you issued them.
- **PDF:** **Print / PDF** opens the document on its own page. Choose **Save as PDF** in the print dialog.

## How the security works

The app never decides on its own who sees what: the database does.

- Every clinic-owned table has a `clinic_id`, and **Row Level Security** checks it on every read and write.
- `clinic_role_of()`, `is_clinic_member()` and `has_clinic_role()` answer "what is this signed-in user allowed to do in this clinic?" Every policy uses them.
- A **suspended or cancelled clinic** is closed to its staff automatically; its data stays intact.
- Users can change only safe columns. For example, a clinic owner cannot change their own clinic's status, and nobody can change their own email or make themselves an admin.
- Super Admin rights exist only in `platform_admins`, which only SQL can write to.
- The **audit log** can only be written through `log_event()` and cannot be edited or deleted from the app.
- Signed-out visitors (`anon`) have no access to any table or function.
- Only you (platform admins) can create invoices, record payments or void anything. Clinic owners and administrators can read only their own clinic's VETFLOW invoices and receipts, and can still do so while their clinic is suspended. Vets, other staff and pet owners can't see them.

### Tested before handover
Both migrations were run against PostgreSQL 16, using a stand-in for Supabase's `auth` schema. The billing migration passed 49 further checks, including numbering, overpayment, voids, overdue status, monthly invoices without duplicates, and clinic isolation. The foundation migration passed 47 checks, including:
- clinic A's staff cannot see, edit or add anything in clinic B;
- vets cannot manage staff or read subscriptions and the audit log;
- the last owner cannot be removed;
- suspending a clinic locks out its staff;
- signed-out visitors get nothing.

The React code was compiled to check every file and import. It was **not** run against a live Supabase project, so do the step 4 walk-through first.

## Development rules
- Use fictional people and pets until security testing is complete.
- Every new clinic table gets `clinic_id`, RLS enabled, policies that use the helper functions, and only the column grants it needs.
- New database changes go in a **new** migration file. Never edit one that has already run.
- Keep the secret / service_role key out of the app and out of Git.

## Next: Phase 2
The public clinic website: home, about, services, veterinarians and contact pages, and an appointment request form connected to VETFLOW.
