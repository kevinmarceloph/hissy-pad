-- Recurring plans are gone (2026-11-30): a line can be a recurring item since 2026-11-27, with
-- hours and chosen weekdays of its own, and no build reads this table any more. Dropping it
-- takes its policies, its trigger, its index and its place in the realtime publication along.
drop table if exists public.recurring_plans;
