-- Items on the gift board that are one fact instead of a list of people:
-- 'word' (candle colour: "Đỏ") and 'number' (how many blessing leaves: "50").
alter table public.gift_items add column if not exists kind text not null default 'people';
alter table public.gift_items add column if not exists value text not null default '';
alter table public.gift_items drop constraint if exists gift_items_kind_check;
alter table public.gift_items add constraint gift_items_kind_check check (kind in ('people', 'word', 'number'));
alter table public.gift_items drop constraint if exists gift_items_value_check;
alter table public.gift_items add constraint gift_items_value_check check (length(value) <= 30);
