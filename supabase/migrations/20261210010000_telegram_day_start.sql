-- The Telegram bot reads the account's day start (hour_settings 'day.start'), so its
-- "today" and its days start when the apps' do. It reads as the service role; say so,
-- rather than lean on default grants.
grant select on public.hour_settings to service_role;
