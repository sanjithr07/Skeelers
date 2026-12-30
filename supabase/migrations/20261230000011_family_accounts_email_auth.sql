-- ============================================================================
-- Migration: 000015 - Email + Password Family Accounts & Multi-Sibling Portal
-- 1. Replaces legacy passwordless Name+DOB portal sessions & anon SECURITY
--    DEFINER RPCs with Supabase Auth family accounts (1 family -> N siblings).
-- 2. Enables parents to register children/siblings, sign in with email +
--    password, reset forgotten passwords, and update their own children's
--    profile details safely via RLS + trigger-enforced column guards.
-- 3. Fixes ID-sequence trigger execution for RLS-authorized inserts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Drop legacy passwordless student portal artifacts & anon RPCs
-- ----------------------------------------------------------------------------
drop function if exists public.register_student(
  text, date, text, text, text, text, text, text, text, text, text, text
);
drop function if exists public.student_portal_lookup(text, date, text);
drop function if exists public.student_portal_me(text);
drop function if exists public.student_portal_logout(text);

drop function if exists private.issue_student_portal_session(uuid);
drop function if exists private.hash_portal_token(text);
drop function if exists private.build_student_portal_payload(public.students);

drop table if exists public.student_portal_sessions;

-- ----------------------------------------------------------------------------
-- 2. Harden sequence-assignment trigger helpers (SECURITY DEFINER in private)
-- ----------------------------------------------------------------------------
create or replace function private.assign_student_code()
returns trigger
language plpgsql
security definer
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
security definer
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
security definer
set search_path = ''
as $$
begin
  if new.admin_code is null or btrim(new.admin_code) = '' then
    new.admin_code := 'ADM-' || lpad(nextval('public.admin_code_seq')::text, 3, '0');
  end if;
  return new;
end;
$$;

revoke all on function private.assign_student_code() from public, anon, authenticated;
revoke all on function private.assign_coach_code() from public, anon, authenticated;
revoke all on function private.assign_admin_code() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Family Accounts Table (1 Auth User / Email -> N Student Profiles)
-- ----------------------------------------------------------------------------
create table if not exists public.family_accounts (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null check (char_length(btrim(email)) >= 5),
  primary_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists family_accounts_email_idx
  on public.family_accounts (lower(btrim(email)));

create or replace function private.guard_family_account_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_jwt_email text;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or (select private.is_admin()) then
    new.email := lower(btrim(coalesce(new.email, '')));
    new.primary_phone := nullif(btrim(coalesce(new.primary_phone, '')), '');
    return new;
  end if;

  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  v_jwt_email := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  if v_jwt_email is null then
    raise exception 'Verified email claim is required on your session.' using errcode = '42501';
  end if;

  if TG_OP = 'INSERT' then
    new.auth_user_id := (select auth.uid());
  elsif TG_OP = 'UPDATE' then
    if new.id is distinct from old.id or new.auth_user_id is distinct from old.auth_user_id then
      raise exception 'Family account ownership cannot be reassigned.' using errcode = '42501';
    end if;
  end if;

  new.email := v_jwt_email;
  new.primary_phone := nullif(btrim(coalesce(new.primary_phone, '')), '');
  return new;
end;
$$;

drop trigger if exists trg_family_accounts_01_guard on public.family_accounts;
create trigger trg_family_accounts_01_guard
  before insert or update on public.family_accounts
  for each row execute function private.guard_family_account_write();

drop trigger if exists trg_family_accounts_updated_at on public.family_accounts;
create trigger trg_family_accounts_updated_at
  before update on public.family_accounts
  for each row execute function private.set_updated_at();

alter table public.family_accounts enable row level security;
revoke all on public.family_accounts from public, anon, authenticated;
grant select, insert, update on public.family_accounts to authenticated;

create policy family_accounts_select_own_or_admin
  on public.family_accounts for select
  to authenticated
  using (
    auth_user_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy family_accounts_insert_own_or_admin
  on public.family_accounts for insert
  to authenticated
  with check (
    auth_user_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy family_accounts_update_own_or_admin
  on public.family_accounts for update
  to authenticated
  using (
    auth_user_id = (select auth.uid())
    or (select private.is_admin())
  )
  with check (
    auth_user_id = (select auth.uid())
    or (select private.is_admin())
  );

-- ----------------------------------------------------------------------------
-- 4. Link Students to Family Accounts & Lock Protected Columns via Trigger
-- ----------------------------------------------------------------------------
alter table public.students
  add column if not exists family_account_id uuid references public.family_accounts(id) on delete set null;

create index if not exists students_family_account_id_idx
  on public.students (family_account_id)
  where deleted_at is null;

drop view if exists public.students_with_age;
create view public.students_with_age
with (security_invoker = true) as
select
  s.*,
  extract(year from age((now() at time zone 'Asia/Kolkata')::date, s.date_of_birth))::integer as age_years
from public.students s
where s.deleted_at is null;

grant select on public.students_with_age to authenticated;

create or replace function private.guard_student_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owned_family boolean;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or (select private.is_admin()) then
    return new;
  end if;

  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if new.family_account_id is null then
    raise exception 'A family account is required.' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.family_accounts fa
    where fa.id = new.family_account_id
      and fa.auth_user_id = (select auth.uid())
  ) into v_owned_family;

  if not coalesce(v_owned_family, false) then
    raise exception 'Forbidden: student profile must belong to your family account.' using errcode = '42501';
  end if;

  if TG_OP = 'INSERT' then
    -- Force club-controlled fields on self-registration (trg_students_code runs next alphabetically)
    new.student_code := null;
    new.fee_status := 'pending';
    new.last_fee_paid_on := null;
    new.fee_notes := null;
    new.active := true;
    new.deleted_at := null;
  elsif TG_OP = 'UPDATE' then
    if old.deleted_at is not null or not old.active then
      raise exception 'Inactive profiles cannot be edited by families. Contact Skeelers Admin.' using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.student_code is distinct from old.student_code
       or new.family_account_id is distinct from old.family_account_id
       or new.fee_status is distinct from old.fee_status
       or new.last_fee_paid_on is distinct from old.last_fee_paid_on
       or new.fee_notes is distinct from old.fee_notes
       or new.active is distinct from old.active
       or new.deleted_at is distinct from old.deleted_at then
      raise exception 'Forbidden: student ID, fee status, active status, and family ownership are admin-managed.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.audit_student_family_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or (select private.is_admin()) then
    return new;
  end if;

  if TG_OP = 'INSERT' then
    insert into public.audit_logs (entity_type, entity_id, action, after_data)
    values (
      'student',
      new.id,
      'student_self_registered',
      jsonb_build_object(
        'student_code', new.student_code,
        'full_name', new.full_name,
        'family_account_id', new.family_account_id
      )
    );
  elsif TG_OP = 'UPDATE' then
    insert into public.audit_logs (entity_type, entity_id, action, before_data, after_data)
    values (
      'student',
      new.id,
      'student_profile_updated_by_family',
      jsonb_build_object(
        'full_name', old.full_name,
        'date_of_birth', old.date_of_birth,
        'phone', old.phone,
        'guardian_name', old.guardian_name,
        'guardian_phone', old.guardian_phone,
        'occupation_status', old.occupation_status
      ),
      jsonb_build_object(
        'full_name', new.full_name,
        'date_of_birth', new.date_of_birth,
        'phone', new.phone,
        'guardian_name', new.guardian_name,
        'guardian_phone', new.guardian_phone,
        'occupation_status', new.occupation_status
      )
    );
  end if;

  return new;
end;
$$;

revoke all on function private.audit_student_family_write() from public, anon, authenticated;

-- Alphabetical order: trg_students_01_guard -> trg_students_code -> trg_students_updated_at -> trg_students_90_audit
drop trigger if exists trg_students_01_guard on public.students;
create trigger trg_students_01_guard
  before insert or update on public.students
  for each row execute function private.guard_student_write();

drop trigger if exists trg_students_90_audit on public.students;
create trigger trg_students_90_audit
  after insert or update on public.students
  for each row execute function private.audit_student_family_write();

-- ----------------------------------------------------------------------------
-- 5. Family RLS Policies across Students, Classes, Attendance, and Fees
-- ----------------------------------------------------------------------------

-- Active club catalog visible to authenticated families as well as anon
create policy locations_select_authenticated_active
  on public.locations for select
  to authenticated
  using (active = true);

create policy classes_select_authenticated_active
  on public.classes for select
  to authenticated
  using (active = true);

create policy class_slots_select_authenticated_active
  on public.class_slots for select
  to authenticated
  using (active = true);

-- Parents can read, insert, and update ONLY students linked to their family_accounts row
create policy students_select_family
  on public.students for select
  to authenticated
  using (
    deleted_at is null
    and exists (
      select 1
      from public.family_accounts fa
      where fa.id = students.family_account_id
        and fa.auth_user_id = (select auth.uid())
    )
  );

create policy students_insert_family
  on public.students for insert
  to authenticated
  with check (
    deleted_at is null
    and active = true
    and fee_status = 'pending'
    and last_fee_paid_on is null
    and fee_notes is null
    and exists (
      select 1
      from public.family_accounts fa
      where fa.id = students.family_account_id
        and fa.auth_user_id = (select auth.uid())
    )
  );

create policy students_update_family
  on public.students for update
  to authenticated
  using (
    deleted_at is null
    and active = true
    and exists (
      select 1
      from public.family_accounts fa
      where fa.id = students.family_account_id
        and fa.auth_user_id = (select auth.uid())
    )
  )
  with check (
    deleted_at is null
    and active = true
    and exists (
      select 1
      from public.family_accounts fa
      where fa.id = students.family_account_id
        and fa.auth_user_id = (select auth.uid())
    )
  );

-- Class enrollments visible for own family's students
create policy class_students_select_family
  on public.class_students for select
  to authenticated
  using (
    active = true
    and exists (
      select 1
      from public.students s
      join public.family_accounts fa on fa.id = s.family_account_id
      where s.id = class_students.student_id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );

-- Attendance records & non-cancelled sessions visible for own family's students
create policy attendance_records_select_family
  on public.attendance_records for select
  to authenticated
  using (
    exists (
      select 1
      from public.students s
      join public.family_accounts fa on fa.id = s.family_account_id
      where s.id = attendance_records.student_id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );

create policy attendance_sessions_select_family
  on public.attendance_sessions for select
  to authenticated
  using (
    status <> 'cancelled'
    and exists (
      select 1
      from public.attendance_records ar
      join public.students s on s.id = ar.student_id
      join public.family_accounts fa on fa.id = s.family_account_id
      where ar.session_id = attendance_sessions.id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );

-- Monthly fee ledger read-only for own family's students
create policy student_monthly_fees_select_family
  on public.student_monthly_fees for select
  to authenticated
  using (
    exists (
      select 1
      from public.students s
      join public.family_accounts fa on fa.id = s.family_account_id
      where s.id = student_monthly_fees.student_id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Shared Input Validation Helper + SECURITY INVOKER Family RPCs
-- ----------------------------------------------------------------------------
create or replace function private.validate_student_profile(
  p_full_name text,
  p_date_of_birth date,
  p_address text,
  p_phone text,
  p_guardian_name text,
  p_guardian_phone text,
  p_email text,
  p_blood_group text,
  p_occupation_status text,
  p_school_name text,
  p_school_board text,
  p_college_name text,
  p_fallback_email text default null
)
returns table (
  full_name text,
  address text,
  phone text,
  guardian_name text,
  guardian_phone text,
  email text,
  blood_group text,
  occupation_status text,
  school_name text,
  school_board text,
  college_name text,
  age_years integer,
  primary_key text
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_raw_school_name text := nullif(btrim(coalesce(p_school_name, '')), '');
  v_raw_school_board text := case lower(btrim(coalesce(p_school_board, '')))
    when '' then null
    when 'cbse' then 'CBSE'
    when 'state' then 'State'
    when 'metric' then 'Metric'
    when 'matric' then 'Metric'
    when 'icse' then 'ICSE'
    when 'other' then 'Other'
    else btrim(p_school_board)
  end;
  v_raw_college_name text := nullif(btrim(coalesce(p_college_name, '')), '');
begin
  full_name := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  address := btrim(coalesce(p_address, ''));
  phone := nullif(btrim(coalesce(p_phone, '')), '');
  guardian_name := nullif(btrim(coalesce(p_guardian_name, '')), '');
  guardian_phone := nullif(btrim(coalesce(p_guardian_phone, '')), '');
  email := coalesce(nullif(lower(btrim(coalesce(p_email, ''))), ''), p_fallback_email);
  blood_group := nullif(upper(btrim(coalesce(p_blood_group, ''))), '');
  if blood_group is not null and blood_group not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN') then
    raise exception 'Please select a valid blood group.' using errcode = '22023';
  elsif blood_group = 'UNKNOWN' then
    blood_group := 'Unknown';
  end if;

  occupation_status := case lower(btrim(coalesce(p_occupation_status, '')))
    when '' then null
    when 'school' then 'School'
    when 'college' then 'College'
    when 'working' then 'Working'
    when 'other' then 'Other'
    else btrim(p_occupation_status)
  end;

  if char_length(full_name) < 2 then
    raise exception 'Full name must be at least 2 characters.' using errcode = '22023';
  end if;

  if p_date_of_birth is null or p_date_of_birth > v_today_ist or p_date_of_birth < date '1920-01-01' then
    raise exception 'Please enter a valid date of birth.' using errcode = '22023';
  end if;

  if char_length(address) < 3 then
    raise exception 'Address is required.' using errcode = '22023';
  end if;

  age_years := extract(year from age(v_today_ist, p_date_of_birth))::integer;

  if age_years < 18 then
    if guardian_name is null or guardian_phone is null then
      raise exception 'Parent/guardian name and phone are required for students under 18.' using errcode = '22023';
    end if;
  else
    if phone is null and guardian_phone is null then
      raise exception 'Phone number is required for students 18 and above.' using errcode = '22023';
    end if;
  end if;

  if occupation_status is null or occupation_status not in ('School', 'College', 'Working', 'Other') then
    raise exception 'Please select a valid current status (School, College, Working, or Other).' using errcode = '22023';
  end if;

  if occupation_status = 'School' then
    if v_raw_school_name is null or v_raw_school_board is null then
      raise exception 'School name and school board are required when School is selected.' using errcode = '22023';
    end if;
    if v_raw_school_board not in ('CBSE', 'State', 'Metric', 'ICSE', 'Other') then
      raise exception 'Please select a valid school board.' using errcode = '22023';
    end if;
    school_name := v_raw_school_name;
    school_board := v_raw_school_board;
    college_name := null;
  elsif occupation_status = 'College' then
    if v_raw_college_name is null then
      raise exception 'College name is required when College is selected.' using errcode = '22023';
    end if;
    school_name := null;
    school_board := null;
    college_name := v_raw_college_name;
  else
    school_name := null;
    school_board := null;
    college_name := null;
  end if;

  primary_key := private.normalize_phone_key(coalesce(guardian_phone, phone));
  if char_length(primary_key) < 7 then
    raise exception 'Please enter a valid contact phone number.' using errcode = '22023';
  end if;

  return next;
end;
$$;

revoke all on function private.validate_student_profile(
  text, date, text, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function private.validate_student_profile(
  text, date, text, text, text, text, text, text, text, text, text, text, text
) to authenticated;

create or replace function public.family_ensure_account(
  p_primary_phone text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p_primary_phone, '')), '');
  v_account public.family_accounts%rowtype;
begin
  if v_uid is null or v_email is null then
    raise exception 'Please sign in with a valid email account first.' using errcode = '42501';
  end if;

  insert into public.family_accounts (auth_user_id, email, primary_phone)
  values (v_uid, v_email, v_phone)
  on conflict (auth_user_id) do update
    set email = excluded.email,
        primary_phone = coalesce(public.family_accounts.primary_phone, excluded.primary_phone)
  returning * into v_account;

  return jsonb_build_object(
    'id', v_account.id,
    'email', v_account.email,
    'primary_phone', v_account.primary_phone
  );
end;
$$;

create or replace function public.family_register_student(
  p_full_name text,
  p_date_of_birth date,
  p_address text,
  p_phone text default null,
  p_guardian_name text default null,
  p_guardian_phone text default null,
  p_email text default null,
  p_blood_group text default null,
  p_occupation_status text default null,
  p_school_name text default null,
  p_school_board text default null,
  p_college_name text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_clean record;
  v_family_id uuid;
  v_existing record;
  v_inserted public.students%rowtype;
begin
  if v_uid is null or v_jwt_email is null then
    raise exception 'Please sign in with your verified family email before registering a student.' using errcode = '42501';
  end if;

  select * into v_clean
  from private.validate_student_profile(
    p_full_name, p_date_of_birth, p_address, p_phone, p_guardian_name, p_guardian_phone,
    p_email, p_blood_group, p_occupation_status, p_school_name, p_school_board, p_college_name,
    v_jwt_email
  );

  v_family_id := (public.family_ensure_account(coalesce(v_clean.guardian_phone, v_clean.phone))->>'id')::uuid;

  -- Check duplicate within own family first
  select s.id, s.student_code
  into v_existing
  from public.students s
  where s.family_account_id = v_family_id
    and s.deleted_at is null
    and private.normalize_name(s.full_name) = private.normalize_name(v_clean.full_name)
    and s.date_of_birth = p_date_of_birth
    and private.normalize_phone_key(coalesce(nullif(btrim(s.guardian_phone), ''), s.phone, '')) = v_clean.primary_key
  limit 1;

  if found then
    return jsonb_build_object(
      'status', 'duplicate',
      'message', 'This student is already registered under your family account.',
      'student_code', v_existing.student_code
    );
  end if;

  begin
    insert into public.students (
      family_account_id,
      full_name,
      date_of_birth,
      phone,
      guardian_name,
      guardian_phone,
      address,
      email,
      blood_group,
      occupation_status,
      school_name,
      school_board,
      college_name
    ) values (
      v_family_id,
      v_clean.full_name,
      p_date_of_birth,
      v_clean.phone,
      v_clean.guardian_name,
      v_clean.guardian_phone,
      v_clean.address,
      v_clean.email,
      v_clean.blood_group,
      v_clean.occupation_status,
      v_clean.school_name,
      v_clean.school_board,
      v_clean.college_name
    )
    returning * into v_inserted;
  exception when unique_violation then
    return jsonb_build_object(
      'status', 'duplicate',
      'message', 'A student with the same name, date of birth, and phone number is already registered under another account. Please sign in with that family email or contact Skeelers Admin.'
    );
  end;

  return jsonb_build_object(
    'status', 'created',
    'student', jsonb_build_object(
      'id', v_inserted.id,
      'student_code', v_inserted.student_code,
      'full_name', v_inserted.full_name,
      'date_of_birth', v_inserted.date_of_birth,
      'age_years', v_clean.age_years,
      'phone', v_inserted.phone,
      'guardian_name', v_inserted.guardian_name,
      'guardian_phone', v_inserted.guardian_phone,
      'address', v_inserted.address,
      'email', v_inserted.email,
      'blood_group', v_inserted.blood_group,
      'occupation_status', v_inserted.occupation_status,
      'school_name', v_inserted.school_name,
      'school_board', v_inserted.school_board,
      'college_name', v_inserted.college_name,
      'fee_status', v_inserted.fee_status,
      'last_fee_paid_on', v_inserted.last_fee_paid_on
    )
  );
end;
$$;

create or replace function public.family_update_student(
  p_student_id uuid,
  p_full_name text,
  p_date_of_birth date,
  p_address text,
  p_phone text default null,
  p_guardian_name text default null,
  p_guardian_phone text default null,
  p_email text default null,
  p_blood_group text default null,
  p_occupation_status text default null,
  p_school_name text default null,
  p_school_board text default null,
  p_college_name text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_existing public.students%rowtype;
  v_clean record;
  v_updated public.students%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Student ID is required.' using errcode = '22023';
  end if;

  select s.* into v_existing
  from public.students s
  join public.family_accounts fa on fa.id = s.family_account_id
  where s.id = p_student_id
    and s.deleted_at is null
    and fa.auth_user_id = v_uid
  limit 1;

  if not found then
    raise exception 'Student profile not found under your family account.' using errcode = '42501';
  end if;

  if not v_existing.active then
    raise exception 'Inactive profiles cannot be edited here. Contact Skeelers Admin.' using errcode = '42501';
  end if;

  select * into v_clean
  from private.validate_student_profile(
    p_full_name, p_date_of_birth, p_address, p_phone, p_guardian_name, p_guardian_phone,
    p_email, p_blood_group, p_occupation_status, p_school_name, p_school_board, p_college_name,
    v_jwt_email
  );

  begin
    update public.students
    set full_name = v_clean.full_name,
        date_of_birth = p_date_of_birth,
        phone = v_clean.phone,
        guardian_name = v_clean.guardian_name,
        guardian_phone = v_clean.guardian_phone,
        address = v_clean.address,
        email = v_clean.email,
        blood_group = v_clean.blood_group,
        occupation_status = v_clean.occupation_status,
        school_name = v_clean.school_name,
        school_board = v_clean.school_board,
        college_name = v_clean.college_name
    where id = v_existing.id
    returning * into v_updated;
  exception when unique_violation then
    raise exception 'Another student with the same name, date of birth, and phone number already exists.' using errcode = '23505';
  end;

  return jsonb_build_object(
    'status', 'updated',
    'student', jsonb_build_object(
      'id', v_updated.id,
      'student_code', v_updated.student_code,
      'full_name', v_updated.full_name,
      'date_of_birth', v_updated.date_of_birth,
      'age_years', v_clean.age_years,
      'phone', v_updated.phone,
      'guardian_name', v_updated.guardian_name,
      'guardian_phone', v_updated.guardian_phone,
      'address', v_updated.address,
      'email', v_updated.email,
      'blood_group', v_updated.blood_group,
      'occupation_status', v_updated.occupation_status,
      'school_name', v_updated.school_name,
      'school_board', v_updated.school_board,
      'college_name', v_updated.college_name,
      'active', v_updated.active
    )
  );
end;
$$;

create or replace function public.family_portal_dashboard()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_curr_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_account public.family_accounts%rowtype;
  v_children jsonb := '[]'::jsonb;
  v_rec record;
  v_total integer;
  v_present integer;
  v_absent integer;
  v_excused integer;
  v_pct numeric;
  v_curr_fee_status text;
  v_last_paid date;
  v_classes jsonb;
  v_fee_history jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into v_account
  from public.family_accounts fa
  where fa.auth_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object(
      'status', 'no_students',
      'account', jsonb_build_object(
        'email', v_jwt_email,
        'primary_phone', null
      ),
      'current_fee_month', v_curr_month,
      'children', '[]'::jsonb
    );
  end if;

  for v_rec in
    select
      s.*,
      extract(year from age(v_today_ist, s.date_of_birth))::integer as age_years
    from public.students s
    where s.family_account_id = v_account.id
      and s.deleted_at is null
    order by s.active desc, s.student_code asc
  loop
    select
      count(*)::integer,
      count(*) filter (where ar.status = 'present')::integer,
      count(*) filter (where ar.status = 'absent')::integer,
      count(*) filter (where ar.status = 'excused')::integer
    into v_total, v_present, v_absent, v_excused
    from public.attendance_records ar
    join public.attendance_sessions ases on ases.id = ar.session_id
    where ar.student_id = v_rec.id
      and ases.status <> 'cancelled';

    if (v_present + v_absent) > 0 then
      v_pct := round((v_present::numeric / (v_present + v_absent)::numeric) * 100, 1);
    else
      v_pct := null;
    end if;

    select coalesce(
      (select smf.status
       from public.student_monthly_fees smf
       where smf.student_id = v_rec.id and smf.fee_month = v_curr_month
       limit 1),
      'pending'
    ) into v_curr_fee_status;

    select coalesce(
      (select max(smf.paid_on)
       from public.student_monthly_fees smf
       where smf.student_id = v_rec.id and smf.status = 'paid'),
      v_rec.last_fee_paid_on
    ) into v_last_paid;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'class_id', c.id,
          'class_name', c.name,
          'location_name', l.name,
          'slots', coalesce(
            (
              select jsonb_agg(
                coalesce(sl.label, to_char(sl.start_time, 'HH12:MI AM'))
                order by sl.day_of_week, sl.start_time
              )
              from public.class_slots sl
              where sl.class_id = c.id and sl.active = true
            ),
            '[]'::jsonb
          )
        )
        order by l.name, c.name
      ),
      '[]'::jsonb
    )
    into v_classes
    from public.class_students cs
    join public.classes c on c.id = cs.class_id and c.active = true
    join public.locations l on l.id = c.location_id and l.active = true
    where cs.student_id = v_rec.id
      and cs.active = true;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'fee_month', fh.fee_month,
          'status', fh.status,
          'amount', fh.amount,
          'paid_on', fh.paid_on,
          'payment_method', fh.payment_method
        )
        order by fh.fee_month desc
      ),
      '[]'::jsonb
    )
    into v_fee_history
    from (
      select fee_month, status, amount, paid_on, payment_method
      from public.student_monthly_fees
      where student_id = v_rec.id
      order by fee_month desc
      limit 6
    ) fh;

    v_children := v_children || jsonb_build_array(
      jsonb_build_object(
        'student', jsonb_build_object(
          'id', v_rec.id,
          'student_code', v_rec.student_code,
          'full_name', v_rec.full_name,
          'date_of_birth', v_rec.date_of_birth,
          'age_years', v_rec.age_years,
          'phone', v_rec.phone,
          'guardian_name', v_rec.guardian_name,
          'guardian_phone', v_rec.guardian_phone,
          'address', v_rec.address,
          'email', v_rec.email,
          'blood_group', v_rec.blood_group,
          'occupation_status', v_rec.occupation_status,
          'school_name', v_rec.school_name,
          'school_board', v_rec.school_board,
          'college_name', v_rec.college_name,
          'active', v_rec.active,
          'fee_status', v_curr_fee_status,
          'last_fee_paid_on', v_last_paid
        ),
        'stats', jsonb_build_object(
          'total_sessions', v_total,
          'present_count', v_present,
          'absent_count', v_absent,
          'excused_count', v_excused,
          'attendance_percentage', v_pct
        ),
        'enrolled_classes', v_classes,
        'fee_history', v_fee_history
      )
    );
  end loop;

  return jsonb_build_object(
    'status', case when jsonb_array_length(v_children) > 0 then 'ok' else 'no_students' end,
    'account', jsonb_build_object(
      'id', v_account.id,
      'email', coalesce(v_jwt_email, v_account.email),
      'primary_phone', v_account.primary_phone
    ),
    'current_fee_month', v_curr_month,
    'children', v_children
  );
end;
$$;

revoke all on function public.family_ensure_account(text) from public, anon;
grant execute on function public.family_ensure_account(text) to authenticated;

revoke all on function public.family_register_student(
  text, date, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.family_register_student(
  text, date, text, text, text, text, text, text, text, text, text, text
) to authenticated;

revoke all on function public.family_update_student(
  uuid, text, date, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.family_update_student(
  uuid, text, date, text, text, text, text, text, text, text, text, text, text
) to authenticated;

revoke all on function public.family_portal_dashboard() from public, anon;
grant execute on function public.family_portal_dashboard() to authenticated;
