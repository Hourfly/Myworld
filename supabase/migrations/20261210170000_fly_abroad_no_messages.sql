-- Fly Abroad must not create a separate chat or messaging feature.
-- The table was created empty during the initial feature foundation; remove only that isolated table.
drop table if exists public.fly_abroad_messages;