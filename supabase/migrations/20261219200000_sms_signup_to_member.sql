-- Website SMS sign-ups (dang-ky-sms.html → sms_signups) become members automatically:
-- Active (they ticked the consent box) and flagged needs_review so the admin
-- "Hội viên" page shows them in the "Đăng ký SMS mới" panel to pick a group.
alter table public.members add column if not exists needs_review boolean not null default false;

create or replace function public.sms_signup_to_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare d text := right(regexp_replace(coalesce(new.phone,''),'\D','','g'),10); pretty text; mid uuid;
begin
  if length(d) <> 10 or not new.consent then return new; end if;
  pretty := '(' || substr(d,1,3) || ') ' || substr(d,4,3) || '-' || substr(d,7,4);
  select id into mid from members where right(regexp_replace(coalesce(phone,''),'\D','','g'),10) = d order by created_at limit 1;
  if mid is null then
    insert into members(full_name, phone, sms_opt_in, needs_review, notes)
    values (new.full_name, pretty, true, true, 'Tự đăng ký SMS trên website ' || to_char(new.created_at at time zone 'America/Los_Angeles','MM/DD/YYYY'));
  else
    update members set sms_opt_in = true, is_active = true, needs_review = true, updated_at = now() where id = mid;
  end if;
  return new;
end $$;

drop trigger if exists sms_signup_to_member on public.sms_signups;
create trigger sms_signup_to_member after insert on public.sms_signups
  for each row execute function public.sms_signup_to_member();
