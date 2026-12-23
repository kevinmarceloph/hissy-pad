-- A checkbox line: a bullet with a box beside it that one click ticks. Ticked is `done`, so
-- there is nothing else to store. The clients keep it apart from numbered, header and
-- divider (kindOf, setKind and normalizeRow in core), so there is no check here: a client
-- that does not know the column leaves it as it was and draws the row as a plain line.
alter table public.nodes add column if not exists checkbox boolean not null default false;
