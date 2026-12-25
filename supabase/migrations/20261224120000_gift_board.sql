-- Gift-day board: the admin reads "tới cam … Hải 1 thùng" on admin-phat-qua.html and
-- man-hinh-phat-qua.html shows it live. Admins only (the live screen is signed in too).
create table if not exists public.gift_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 60),
  unit text not null default '' check (length(unit) <= 30),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.gift_pledges (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.gift_items(id) on delete restrict,
  person_name text not null check (length(btrim(person_name)) between 1 and 120),
  amount numeric(14,2) not null check (amount > 0),
  unit text not null default '' check (length(unit) <= 30),
  created_at timestamptz not null default now()
);
create index if not exists gift_pledges_item_idx on public.gift_pledges(item_id, created_at desc);

create table if not exists public.gift_board (
  id integer primary key default 1 check (id = 1),
  title text not null default 'Đăng ký phát quà',
  current_item_id uuid references public.gift_items(id) on delete set null
);

alter table public.gift_items enable row level security;
alter table public.gift_pledges enable row level security;
alter table public.gift_board enable row level security;

drop policy if exists "Admins manage gift items" on public.gift_items;
create policy "Admins manage gift items" on public.gift_items for all to authenticated
using ((select private.current_user_role()) = 'admin') with check ((select private.current_user_role()) = 'admin');
drop policy if exists "Admins manage gift pledges" on public.gift_pledges;
create policy "Admins manage gift pledges" on public.gift_pledges for all to authenticated
using ((select private.current_user_role()) = 'admin') with check ((select private.current_user_role()) = 'admin');
drop policy if exists "Admins manage gift board" on public.gift_board;
create policy "Admins manage gift board" on public.gift_board for all to authenticated
using ((select private.current_user_role()) = 'admin') with check ((select private.current_user_role()) = 'admin');

grant select, insert, update, delete on public.gift_items, public.gift_pledges, public.gift_board to authenticated;
revoke all on public.gift_items, public.gift_pledges, public.gift_board from anon;

insert into public.gift_items (name, unit, position)
select * from (values ('Tiền', '$', 1), ('Cam', 'thùng', 2)) as starter(name, unit, position)
where not exists (select 1 from public.gift_items);
insert into public.gift_board (id, current_item_id)
values (1, (select id from public.gift_items order by position limit 1)) on conflict (id) do nothing;

-- Push changes to the live screen.
do $$
declare t text;
begin
  foreach t in array array['gift_items', 'gift_pledges', 'gift_board'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
