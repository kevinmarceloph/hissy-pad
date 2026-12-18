-- An hour can be declared lost (Kevin, 2026-12-19, "Lost Mode"): it passed with nothing
-- planned for it and no mind paid to what it was for. The apps draw its box in the day's
-- strip with a cross. A build from before does not name the column, so its writes leave it
-- as it is.
alter table public.hour_entries
  add column lost boolean not null default false;
