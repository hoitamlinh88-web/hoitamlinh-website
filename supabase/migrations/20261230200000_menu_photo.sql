-- A menu sent as a picture (menu-bot): the AI's reading waits in status 'checking' until the first
-- command phone says it is right or texts the corrected menu.
alter table public.menu_rounds add column if not exists photo_urls text[] not null default '{}';
alter table public.menu_rounds drop constraint if exists menu_rounds_status_check;
alter table public.menu_rounds add constraint menu_rounds_status_check
  check (status in ('waiting_head', 'waiting_helper', 'checking', 'making', 'sent', 'failed'));
