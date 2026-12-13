-- Weekly menu by text message (menu-bot function).
-- Friday morning the bot texts the head of the kitchen team for today's menu. The head replies with
-- the dishes, or asks the bot to text a helper ("hỏi cô Tuyết"). The reply becomes an AI menu image,
-- texted (MMS) to the person who posts it in the Facebook group.

create table if not exists public.menu_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default true,
  remind_hour integer not null default 8 check (remind_hour between 0 and 23), -- California time, Fridays
  head_name text not null default 'Trưởng ban',
  head_phone text not null,
  poster_phone text not null,
  -- [{ "name": "cô Tuyết", "keys": ["tuyet"], "phone": "+1..." }], keys are lowercase without accents
  helpers jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- The phone numbers are private: they are entered in the Supabase SQL editor, not kept in this public repo:
--   insert into public.menu_settings (id, head_phone, poster_phone, helpers)
--   values (1, '+1...', '+1...', '[{"name":"cô Tuyết","keys":["tuyet"],"phone":"+1..."}]'::jsonb);

create table if not exists public.menu_rounds (
  id uuid primary key default gen_random_uuid(),
  menu_date date not null unique,             -- the Friday (California date)
  status text not null default 'waiting_head'
    check (status in ('waiting_head', 'waiting_helper', 'making', 'sent', 'failed')),
  asked_name text,
  asked_phone text,
  menu_from text,
  menu_text text,
  image_url text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.menu_settings enable row level security;
alter table public.menu_rounds enable row level security;
drop policy if exists "Admins manage menu settings" on public.menu_settings;
create policy "Admins manage menu settings" on public.menu_settings for all to authenticated
using ((select private.current_user_role()) = 'admin') with check ((select private.current_user_role()) = 'admin');
drop policy if exists "Admins read menu rounds" on public.menu_rounds;
create policy "Admins read menu rounds" on public.menu_rounds for select to authenticated
using ((select private.current_user_role()) = 'admin');

-- Secret the cron job sends to menu-bot. No policies: only the service role and SQL can read it.
create table if not exists private.menu_bot_token (id integer primary key default 1 check (id = 1), token text not null);
insert into private.menu_bot_token (token) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (id) do nothing;

-- menu-bot checks the cron's token through this (service role only).
create or replace function public.menu_bot_token_ok(candidate text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from private.menu_bot_token where id = 1 and token = candidate);
$$;
revoke all on function public.menu_bot_token_ok(text) from public, anon, authenticated;
grant execute on function public.menu_bot_token_ok(text) to service_role;

-- Fridays at 15:00 and 16:00 UTC (= 7 and 8 a.m. in California, summer or winter).
-- menu-bot only acts at remind_hour California time, once per Friday.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('menu-bot-remind') where exists (select 1 from cron.job where jobname = 'menu-bot-remind');
select cron.schedule('menu-bot-remind', '0 15,16 * * 5', $$
  select net.http_post(
    url := 'https://rbxebagnwgmhrepnftwp.supabase.co/functions/v1/menu-bot',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', (select token from private.menu_bot_token where id = 1)),
    body := '{"action":"remind"}'::jsonb
  );
$$);
