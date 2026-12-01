-- Reminders: alert 15 min, 30 min or 2 hours before, as well as at the time, 1 hour before and 1 day before.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.reminders'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%alert%' loop
    execute format('alter table public.reminders drop constraint %I', c);
  end loop;
end $$;
alter table public.reminders add constraint reminders_alert_check check (alert in ('at','m15','m30','hour','h2','day'));
