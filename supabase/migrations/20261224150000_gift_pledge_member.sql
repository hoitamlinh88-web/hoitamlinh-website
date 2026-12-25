-- Which member a line on the gift board belongs to. The host reads only a first name;
-- person_name keeps what was read, member_id says who it is once that is known.
alter table public.gift_pledges add column if not exists member_id uuid references public.members(id) on delete set null;
create index if not exists gift_pledges_member_idx on public.gift_pledges(member_id);
