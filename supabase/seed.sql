-- ============================================================================
-- Skeelers Attendance Management System (SAMS) - Initial Seed Data
-- Idempotent seed for confirmed training locations.
-- ============================================================================

insert into public.locations (code, name, address, active)
values
  ('DEC-THL', 'Decathlon Thellakom', 'Decathlon Sports India, Thellakom, Kottayam, Kerala', true),
  ('STJ-THV', 'St John''s Auditorium, Thiruvanchoor', 'St John''s Auditorium, Thiruvanchoor, Kottayam, Kerala', true)
on conflict (code) do update
set name = excluded.name,
    address = excluded.address,
    active = excluded.active;
