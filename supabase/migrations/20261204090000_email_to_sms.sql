-- Email -> SMS: a Google Apps Script in the Hội Gmail (hoitamlinh88@gmail.com) forwards emails
-- sent to hoitamlinh88+tinnhan@gmail.com to the email-inbox Edge Function, which turns each one
-- into a text-message campaign (a draft to approve, or sent right away).

-- One settings row.
create table if not exists public.email_sms_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default true,
  auto_send boolean not null default false,   -- false: create a draft an admin approves
  updated_at timestamptz not null default now()
);
insert into public.email_sms_settings (id) values (1) on conflict (id) do nothing;

-- Only emails from these addresses (e.g. Ban Chấp Hành) are turned into messages.
create table if not exists public.email_sms_senders (
  email text primary key check (email = lower(trim(email)) and email like '%@%'),
  name text,
  created_at timestamptz not null default now()
);

-- What happened to each email (also stops the same email being used twice).
create table if not exists public.email_sms_log (
  id uuid primary key default gen_random_uuid(),
  gmail_id text unique,
  from_email text,
  subject text,
  status text not null check (status in ('draft', 'sent', 'rejected', 'failed')),
  note text,
  campaign_id uuid references public.message_campaigns(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists email_sms_log_created_idx on public.email_sms_log(created_at desc);

-- Campaigns remember where they came from ('email' for this feature).
alter table public.message_campaigns add column if not exists source text;

alter table public.email_sms_settings enable row level security;
alter table public.email_sms_senders enable row level security;
alter table public.email_sms_log enable row level security;
revoke all on public.email_sms_settings, public.email_sms_senders, public.email_sms_log from anon, authenticated;
grant select, update on public.email_sms_settings to authenticated;
grant select, insert, update, delete on public.email_sms_senders to authenticated;
grant select, delete on public.email_sms_log to authenticated;
grant all on public.email_sms_settings, public.email_sms_senders, public.email_sms_log to service_role;

drop policy if exists "Admins manage email sms settings" on public.email_sms_settings;
create policy "Admins manage email sms settings" on public.email_sms_settings for all to authenticated
using ((select private.current_user_role()) = 'admin')
with check ((select private.current_user_role()) = 'admin');

drop policy if exists "Admins manage email sms senders" on public.email_sms_senders;
create policy "Admins manage email sms senders" on public.email_sms_senders for all to authenticated
using ((select private.current_user_role()) = 'admin')
with check ((select private.current_user_role()) = 'admin');

drop policy if exists "Admins read email sms log" on public.email_sms_log;
create policy "Admins read email sms log" on public.email_sms_log for all to authenticated
using ((select private.current_user_role()) = 'admin')
with check ((select private.current_user_role()) = 'admin');
