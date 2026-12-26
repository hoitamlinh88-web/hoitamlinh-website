-- The live screen shows the cover picture until the host presses "Bắt đầu".
alter table public.gift_board add column if not exists started boolean not null default false;
