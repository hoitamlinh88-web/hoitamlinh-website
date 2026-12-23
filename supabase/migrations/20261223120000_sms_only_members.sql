-- Some phones never receive MMS (Twilio error 30005) but do receive SMS. members.sms_only = true
-- sends them plain SMS; a long text goes out as two messages, so a recipient can have two Twilio ids.
alter table public.members add column if not exists sms_only boolean not null default false;
alter table public.message_recipients add column if not exists second_message_id text;
create index if not exists message_recipients_second_id_idx on public.message_recipients(second_message_id);
