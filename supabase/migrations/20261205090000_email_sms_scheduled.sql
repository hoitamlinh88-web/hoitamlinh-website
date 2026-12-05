-- Weekly activity emails are scheduled (10:00 sáng thứ Sáu), so the log gets a "scheduled" status.
alter table public.email_sms_log drop constraint if exists email_sms_log_status_check;
alter table public.email_sms_log add constraint email_sms_log_status_check
  check (status in ('draft', 'scheduled', 'sent', 'rejected', 'failed'));
