-- A campaign can carry a different text for each person (the gift board sends everyone their own list).
-- Empty means: send the campaign's own message.
alter table public.message_recipients add column if not exists message text;
alter table public.message_recipients drop constraint if exists message_recipients_message_check;
alter table public.message_recipients add constraint message_recipients_message_check check (length(message) between 1 and 1500);
