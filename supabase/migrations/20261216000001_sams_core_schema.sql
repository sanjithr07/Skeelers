-- ============================================================================
-- Skeelers Attendance Management System (SAMS) - Core Schema
-- Migration: 000001 - Tables, Constraints, Indexes, and Triggers
-- Timezone policy: Store all timestamps in UTC (timestamptz);
--                  evaluate club calendar dates in 'Asia/Kolkata'.
-- ============================================================================

create extension if not exists pgcrypto;

-- Dedicated non-exposed schema for internal RLS helpers
create schema if not exists private;
revoke all on schema private from public;

-- ----------------------------------------------------------------------------
-- Shared trigger helpers
-- ----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Sequence & formatter for human-readable IDs (SKL-0001, CCH-001, ADM-001)
create sequence if not exists public.student_code_seq start with 1 increment by 1;
create sequence if not exists public.coach_code_seq start with 1 increment by 1;
create sequence if not exists public.admin_code_seq start with 1 increment by 1;

create or replace function private.assign_student_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.student_code is null or btrim(new.student_code) = '' then
    new.student_code := 'SKL-' || lpad(nextval('public.student_code_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create or replace function private.assign_coach_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.coach_code is null or btrim(new.coach_code) = '' then
    new.coach_code := 'CCH-' || lpad(nextval('public.coach_code_seq')::text, 3, '0');
  end if;
  return new;
end;
$$;

create or replace function private.assign_admin_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.admin_code is null or btrim(new.admin_code) = '' then
    new.admin_code := 'ADM-' || lpad(nextval('public.admin_code_seq')::text, 3, '0');
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Staff Profiles, Admin Users, Coaches, and Registered Devices
-- ----------------------------------------------------------------------------
create table public.staff_profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'coach')),
  full_name text not null check (char_length(btrim(full_name)) >= 2),
  email text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index staff_profiles_role_active_idx
  on public.staff_profiles (role, active);

create trigger trg_staff_profiles_updated_at
  before update on public.staff_profiles
  for each row execute function private.set_updated_at();

create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.staff_profiles(id) on delete cascade,
  admin_code text not null unique,
  permissions jsonb not null default '{"manage_locations":true,"manage_classes":true,"manage_coaches":true,"manage_students":true,"correct_attendance":true,"export_reports":true}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_admin_users_code
  before insert on public.admin_users
  for each row execute function private.assign_admin_code();

create trigger trg_admin_users_updated_at
  before update on public.admin_users
  for each row execute function private.set_updated_at();

create table public.coaches (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.staff_profiles(id) on delete set null,
  coach_code text not null unique,
  full_name text not null check (char_length(btrim(full_name)) >= 2),
  phone text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index coaches_active_idx on public.coaches (active);

create trigger trg_coaches_code
  before insert on public.coaches
  for each row execute function private.assign_coach_code();

create trigger trg_coaches_updated_at
  before update on public.coaches
  for each row execute function private.set_updated_at();

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  device_uuid uuid not null unique,
  profile_id uuid references public.staff_profiles(id) on delete set null,
  device_name text,
  app_version text,
  active boolean not null default true,
  last_seen_at timestamptz,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index devices_profile_id_idx on public.devices (profile_id);
create index devices_active_idx on public.devices (active);

create trigger trg_devices_updated_at
  before update on public.devices
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Locations, Classes, and Time Slots
-- ----------------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index locations_active_idx on public.locations (active);

create trigger trg_locations_updated_at
  before update on public.locations
  for each row execute function private.set_updated_at();

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations(id) on delete restrict,
  name text not null check (char_length(btrim(name)) >= 2),
  description text,
  active boolean not null default true,
  created_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index classes_location_id_idx on public.classes (location_id);
create index classes_created_by_idx on public.classes (created_by);
create unique index classes_location_name_uidx
  on public.classes (location_id, lower(btrim(name)));

create trigger trg_classes_updated_at
  before update on public.classes
  for each row execute function private.set_updated_at();

create table public.class_slots (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  -- ISO day of week: 1 = Monday ... 7 = Sunday
  day_of_week smallint not null check (day_of_week between 1 and 7),
  start_time time not null,
  end_time time,
  label text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_slots_time_order_chk check (end_time is null or end_time > start_time)
);

create index class_slots_class_id_idx on public.class_slots (class_id);
create unique index class_slots_unique_active_slot_uidx
  on public.class_slots (class_id, day_of_week, start_time)
  where active = true;

create trigger trg_class_slots_updated_at
  before update on public.class_slots
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Standalone Students & Class Enrollments
-- ----------------------------------------------------------------------------
create table public.students (
  id uuid primary key default gen_random_uuid(),
  student_code text not null unique,
  full_name text not null check (char_length(btrim(full_name)) >= 2),
  date_of_birth date not null check (
    date_of_birth <= (now() at time zone 'Asia/Kolkata')::date
    and date_of_birth >= date '1920-01-01'
  ),
  phone text,
  guardian_name text,
  guardian_phone text,
  address text not null check (char_length(btrim(address)) >= 3),
  email text,
  blood_group text check (
    blood_group is null
    or blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown')
  ),
  school_name text,
  school_board text check (
    school_board is null
    or school_board in ('CBSE', 'State', 'Metric', 'ICSE', 'Other')
  ),
  fee_status text not null default 'pending' check (
    fee_status in ('paid', 'pending', 'overdue', 'exempt')
  ),
  last_fee_paid_on date,
  fee_notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Require at least one contact phone (student phone or guardian phone)
  constraint students_contact_phone_chk check (
    nullif(btrim(coalesce(phone, '')), '') is not null
    or nullif(btrim(coalesce(guardian_phone, '')), '') is not null
  )
);

create index students_active_updated_idx on public.students (active, updated_at) where deleted_at is null;
create index students_name_dob_idx on public.students (lower(regexp_replace(btrim(full_name), '\s+', ' ', 'g')), date_of_birth) where deleted_at is null;

-- Sibling-safe duplicate prevention:
-- Email and parent phone may repeat across siblings, so uniqueness combines
-- normalized full name + DOB + normalized primary phone digits.
create unique index students_dedup_uidx
  on public.students (
    lower(regexp_replace(btrim(full_name), '\s+', ' ', 'g')),
    date_of_birth,
    regexp_replace(coalesce(nullif(btrim(guardian_phone), ''), phone, ''), '[^0-9]', '', 'g')
  )
  where deleted_at is null;

create trigger trg_students_code
  before insert on public.students
  for each row execute function private.assign_student_code();

create trigger trg_students_updated_at
  before update on public.students
  for each row execute function private.set_updated_at();

-- Enrolling a student in a class covers all of that class's time slots by default.
create table public.class_students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  removed_at timestamptz,
  added_by uuid references public.staff_profiles(id) on delete set null,
  removed_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_students_unique_pair unique (class_id, student_id)
);

create index class_students_class_active_idx on public.class_students (class_id, active);
create index class_students_student_id_idx on public.class_students (student_id);
create index class_students_added_by_idx on public.class_students (added_by);
create index class_students_removed_by_idx on public.class_students (removed_by);

create trigger trg_class_students_updated_at
  before update on public.class_students
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Attendance Sessions & Attendance Records
-- ----------------------------------------------------------------------------
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  slot_id uuid references public.class_slots(id) on delete set null,
  session_date date not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  coach_id uuid references public.coaches(id) on delete set null,
  opened_by uuid references public.staff_profiles(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  status text not null default 'open' check (status in ('scheduled', 'open', 'completed', 'cancelled')),
  is_adhoc boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index attendance_sessions_location_date_idx on public.attendance_sessions (location_id, session_date desc);
create index attendance_sessions_class_date_idx on public.attendance_sessions (class_id, session_date desc);
create index attendance_sessions_slot_id_idx on public.attendance_sessions (slot_id);
create index attendance_sessions_coach_id_idx on public.attendance_sessions (coach_id);
create index attendance_sessions_opened_by_idx on public.attendance_sessions (opened_by);
create index attendance_sessions_device_id_idx on public.attendance_sessions (device_id);
create unique index attendance_sessions_slot_date_uidx
  on public.attendance_sessions (class_id, slot_id, session_date)
  where slot_id is not null and status <> 'cancelled';

create trigger trg_attendance_sessions_updated_at
  before update on public.attendance_sessions
  for each row execute function private.set_updated_at();

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete restrict,
  status text not null check (status in ('present', 'absent', 'excused')),
  marked_by uuid references public.staff_profiles(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  last_operation_id uuid,
  marked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  constraint attendance_records_session_student_uidx unique (session_id, student_id)
);

create index attendance_records_student_id_idx on public.attendance_records (student_id);
create index attendance_records_marked_by_idx on public.attendance_records (marked_by);
create index attendance_records_device_id_idx on public.attendance_records (device_id);
create index attendance_records_updated_at_idx on public.attendance_records (updated_at);

create trigger trg_attendance_records_updated_at
  before update on public.attendance_records
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Idempotency Ledger, Audit Logs, and Sync Diagnostics
-- ----------------------------------------------------------------------------
create table public.processed_operations (
  operation_id uuid primary key,
  actor_profile_id uuid references public.staff_profiles(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  result_status text not null check (result_status in ('applied', 'duplicate', 'conflict', 'rejected')),
  response_payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now()
);

create index processed_operations_actor_idx on public.processed_operations (actor_profile_id);
create index processed_operations_device_idx on public.processed_operations (device_id);
create index processed_operations_processed_at_idx on public.processed_operations (processed_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_profile_id uuid references public.staff_profiles(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  entity_type text not null,
  entity_id uuid not null,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_profile_id, created_at desc);
create index audit_logs_device_idx on public.audit_logs (device_id);

create table public.sync_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.devices(id) on delete set null,
  operation_id uuid,
  entity_type text not null,
  result text not null,
  error_code text,
  occurred_at timestamptz not null default now()
);

create index sync_events_device_idx on public.sync_events (device_id, occurred_at desc);
create index sync_events_occurred_at_idx on public.sync_events (occurred_at desc);

-- Security-invoker convenience view for dynamic age calculation
create or replace view public.students_with_age
with (security_invoker = true) as
select
  s.*,
  extract(year from age((now() at time zone 'Asia/Kolkata')::date, s.date_of_birth))::integer as age_years
from public.students s
where s.deleted_at is null;
