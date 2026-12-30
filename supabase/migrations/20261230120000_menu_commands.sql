-- Phones allowed to give the bot orders by text (menu-bot): "hỏi menu" asks the kitchen head right away,
-- "gửi tin hv, th, tht6: ..." texts those member groups.
-- The numbers are private: they are entered in the database, not kept in this public repo:
--   update public.menu_settings set command_phones = '{"+1..."}' where id = 1;
alter table public.menu_settings add column if not exists command_phones text[] not null default '{}';
