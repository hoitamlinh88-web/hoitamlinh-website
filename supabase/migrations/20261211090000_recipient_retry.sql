-- Failed campaign messages are retried once, 1 hour later (twilio-status function).
alter table public.message_recipients add column if not exists retry_count integer not null default 0;
