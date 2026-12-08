-- pgTAP: the Telegram bot can read the day start. Run with `supabase test db`.
begin;
select plan(2);
select ok(has_table_privilege('service_role', 'public.hour_settings', 'select'), 'the bot can read the day start');
select ok(not has_table_privilege('anon', 'public.hour_settings', 'select'), 'and a visitor still cannot');
select * from finish();
rollback;
