-- ============================================================================
-- Skeelers Attendance Management System (SAMS) - RLS Policies & RPC Functions
-- Migration: 000002 - Least-Privilege Grants, RLS, Portal RPCs, Sync & Audit
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Security Helper Functions (Non-Exposed Schema)
-- ----------------------------------------------------------------------------
create or replace function private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select sp.id
  from public.staff_profiles sp
  where sp.auth_user_id = (select auth.uid())
    and sp.active = true
  limit 1;
$$;

create or replace function private.current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select sp.role
  from public.staff_profiles sp
  where sp.auth_user_id = (select auth.uid())
    and sp.active = true
  limit 1;
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles sp
    where sp.auth_user_id = (select auth.uid())
      and sp.active = true
      and sp.role in ('admin', 'coach')
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_profiles sp
    where sp.auth_user_id = (select auth.uid())
      and sp.active = true
      and sp.role = 'admin'
  );
$$;

create or replace function private.normalize_name(p_val text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(p_val, '')), '\s+', ' ', 'g'));
$$;

create or replace function private.normalize_digits(p_val text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(p_val, ''), '[^0-9]', '', 'g');
$$;

-- Allow RLS policy evaluation as authenticated user; keep private unexposed in Data API
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on function private.current_profile_id() to authenticated;
grant execute on function private.current_role() to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.normalize_name(text) to anon, authenticated;
grant execute on function private.normalize_digits(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS & Reset Table Privileges (Least Privilege)
-- ----------------------------------------------------------------------------
alter table public.staff_profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.coaches enable row level security;
alter table public.devices enable row level security;
alter table public.locations enable row level security;
alter table public.classes enable row level security;
alter table public.class_slots enable row level security;
alter table public.students enable row level security;
alter table public.class_students enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.processed_operations enable row level security;
alter table public.audit_logs enable row level security;
alter table public.sync_events enable row level security;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

-- Public club catalog (no PII): Join page may display active locations/classes/slots
grant select on public.locations, public.classes, public.class_slots to anon;

-- Authenticated staff privileges
grant select on
  public.staff_profiles,
  public.admin_users,
  public.coaches,
  public.devices,
  public.locations,
  public.classes,
  public.class_slots,
  public.students,
  public.students_with_age,
  public.class_students,
  public.attendance_sessions,
  public.attendance_records,
  public.processed_operations,
  public.audit_logs,
  public.sync_events
to authenticated;

-- Direct write grants (restricted further by RLS policies below)
grant insert, update on
  public.staff_profiles,
  public.admin_users,
  public.coaches,
  public.locations,
  public.classes,
  public.class_slots,
  public.students,
  public.class_students,
  public.attendance_sessions
to authenticated;

grant update on public.devices to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Row Level Security Policies
-- ----------------------------------------------------------------------------

-- staff_profiles
create policy staff_profiles_select_self_or_admin
  on public.staff_profiles for select
  to authenticated
  using (
    auth_user_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy staff_profiles_insert_admin
  on public.staff_profiles for insert
  to authenticated
  with check ((select private.is_admin()));

create policy staff_profiles_update_admin
  on public.staff_profiles for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- admin_users
create policy admin_users_select_self_or_admin
  on public.admin_users for select
  to authenticated
  using (
    profile_id = (select private.current_profile_id())
    or (select private.is_admin())
  );

create policy admin_users_insert_admin
  on public.admin_users for insert
  to authenticated
  with check ((select private.is_admin()));

create policy admin_users_update_admin
  on public.admin_users for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- coaches
create policy coaches_select_staff
  on public.coaches for select
  to authenticated
  using ((select private.is_staff()));

create policy coaches_insert_admin
  on public.coaches for insert
  to authenticated
  with check ((select private.is_admin()));

create policy coaches_update_admin
  on public.coaches for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- devices (registration/heartbeat handled by register_device RPC; admin manages revocation)
create policy devices_select_own_or_admin
  on public.devices for select
  to authenticated
  using (
    profile_id = (select private.current_profile_id())
    or (select private.is_admin())
  );

create policy devices_update_admin
  on public.devices for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- locations (public active catalog; admin manages)
create policy locations_select_anon_active
  on public.locations for select
  to anon
  using (active = true);

create policy locations_select_staff
  on public.locations for select
  to authenticated
  using ((select private.is_staff()));

create policy locations_insert_admin
  on public.locations for insert
  to authenticated
  with check ((select private.is_admin()));

create policy locations_update_admin
  on public.locations for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- classes
create policy classes_select_anon_active
  on public.classes for select
  to anon
  using (active = true);

create policy classes_select_staff
  on public.classes for select
  to authenticated
  using ((select private.is_staff()));

create policy classes_insert_admin
  on public.classes for insert
  to authenticated
  with check ((select private.is_admin()));

create policy classes_update_admin
  on public.classes for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- class_slots
create policy class_slots_select_anon_active
  on public.class_slots for select
  to anon
  using (active = true);

create policy class_slots_select_staff
  on public.class_slots for select
  to authenticated
  using ((select private.is_staff()));

create policy class_slots_insert_admin
  on public.class_slots for insert
  to authenticated
  with check ((select private.is_admin()));

create policy class_slots_update_admin
  on public.class_slots for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- students (NO direct anon access; coaches read only; admin creates/edits)
create policy students_select_staff
  on public.students for select
  to authenticated
  using ((select private.is_staff()) and deleted_at is null);

create policy students_insert_admin
  on public.students for insert
  to authenticated
  with check ((select private.is_admin()));

create policy students_update_admin
  on public.students for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- class_students (admin and coaches can view and add/remove students in classes)
create policy class_students_select_staff
  on public.class_students for select
  to authenticated
  using ((select private.is_staff()));

create policy class_students_insert_staff
  on public.class_students for insert
  to authenticated
  with check ((select private.is_staff()));

create policy class_students_update_staff
  on public.class_students for update
  to authenticated
  using ((select private.is_staff()))
  with check ((select private.is_staff()));

-- attendance_sessions (all coaches access all locations; coach updates restricted to same IST day)
create policy attendance_sessions_select_staff
  on public.attendance_sessions for select
  to authenticated
  using ((select private.is_staff()));

create policy attendance_sessions_insert_staff
  on public.attendance_sessions for insert
  to authenticated
  with check ((select private.is_staff()));

create policy attendance_sessions_update_staff
  on public.attendance_sessions for update
  to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_staff())
      and status <> 'cancelled'
      and session_date = (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    (select private.is_admin())
    or (
      (select private.is_staff())
      and status in ('open', 'completed')
      and session_date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

-- attendance_records (read via RLS; mutations via sync_attendance_batch & admin_correct_attendance RPCs)
create policy attendance_records_select_staff
  on public.attendance_records for select
  to authenticated
  using ((select private.is_staff()));

-- processed_operations, sync_events, audit_logs
create policy processed_operations_select_admin_or_own
  on public.processed_operations for select
  to authenticated
  using (
    (select private.is_admin())
    or actor_profile_id = (select private.current_profile_id())
  );

create policy sync_events_select_admin
  on public.sync_events for select
  to authenticated
  using ((select private.is_admin()));

create policy audit_logs_select_admin
  on public.audit_logs for select
  to authenticated
  using ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- 4. Public Student Portal RPCs (Sibling-Safe Registration & Name+DOB Lookup)
-- ----------------------------------------------------------------------------
create or replace function public.register_student(
  p_full_name text,
  p_date_of_birth date,
  p_address text,
  p_phone text default null,
  p_guardian_name text default null,
  p_guardian_phone text default null,
  p_email text default null,
  p_blood_group text default null,
  p_school_name text default null,
  p_school_board text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_address text := btrim(coalesce(p_address, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_guardian_name text := nullif(btrim(coalesce(p_guardian_name, '')), '');
  v_guardian_phone text := nullif(btrim(coalesce(p_guardian_phone, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_blood_group text := nullif(upper(btrim(coalesce(p_blood_group, ''))), '');
  v_school_name text := nullif(btrim(coalesce(p_school_name, '')), '');
  v_school_board text := case lower(btrim(coalesce(p_school_board, '')))
    when '' then null
    when 'cbse' then 'CBSE'
    when 'state' then 'State'
    when 'metric' then 'Metric'
    when 'matric' then 'Metric'
    when 'icse' then 'ICSE'
    when 'other' then 'Other'
    else btrim(p_school_board)
  end;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_age integer;
  v_primary_digits text;
  v_existing record;
  v_inserted public.students%rowtype;
begin
  if char_length(v_name) < 2 then
    raise exception 'Full name must be at least 2 characters.' using errcode = '22023';
  end if;

  if p_date_of_birth is null or p_date_of_birth > v_today_ist or p_date_of_birth < date '1920-01-01' then
    raise exception 'Please enter a valid date of birth.' using errcode = '22023';
  end if;

  if char_length(v_address) < 3 then
    raise exception 'Address is required.' using errcode = '22023';
  end if;

  v_age := extract(year from age(v_today_ist, p_date_of_birth))::integer;

  if v_age < 18 then
    if v_guardian_name is null or v_guardian_phone is null then
      raise exception 'Parent/guardian name and phone are required for students under 18.' using errcode = '22023';
    end if;
  else
    if v_phone is null and v_guardian_phone is null then
      raise exception 'Phone number is required for students 18 and above.' using errcode = '22023';
    end if;
  end if;

  v_primary_digits := private.normalize_digits(coalesce(v_guardian_phone, v_phone));
  if char_length(v_primary_digits) < 7 then
    raise exception 'Please enter a valid contact phone number.' using errcode = '22023';
  end if;

  -- Duplicate check: normalized full name + DOB + primary phone digits (allows siblings sharing parent phone/email)
  select id, student_code, full_name
  into v_existing
  from public.students s
  where s.deleted_at is null
    and private.normalize_name(s.full_name) = lower(v_name)
    and s.date_of_birth = p_date_of_birth
    and private.normalize_digits(coalesce(nullif(btrim(s.guardian_phone), ''), s.phone, '')) = v_primary_digits
  limit 1;

  if found then
    return jsonb_build_object(
      'status', 'duplicate',
      'message', 'This student is already registered. Use Name and Date of Birth to view the profile.',
      'student_code', v_existing.student_code
    );
  end if;

  insert into public.students (
    full_name,
    date_of_birth,
    phone,
    guardian_name,
    guardian_phone,
    address,
    email,
    blood_group,
    school_name,
    school_board
  ) values (
    v_name,
    p_date_of_birth,
    v_phone,
    v_guardian_name,
    v_guardian_phone,
    v_address,
    v_email,
    v_blood_group,
    v_school_name,
    v_school_board
  )
  returning * into v_inserted;

  insert into public.audit_logs (
    entity_type,
    entity_id,
    action,
    after_data
  ) values (
    'student',
    v_inserted.id,
    'student_self_registered',
    jsonb_build_object(
      'student_code', v_inserted.student_code,
      'full_name', v_inserted.full_name
    )
  );

  return jsonb_build_object(
    'status', 'created',
    'student', jsonb_build_object(
      'id', v_inserted.id,
      'student_code', v_inserted.student_code,
      'full_name', v_inserted.full_name,
      'date_of_birth', v_inserted.date_of_birth,
      'age_years', v_age,
      'phone', v_inserted.phone,
      'guardian_name', v_inserted.guardian_name,
      'guardian_phone', v_inserted.guardian_phone,
      'address', v_inserted.address,
      'email', v_inserted.email,
      'blood_group', v_inserted.blood_group,
      'school_name', v_inserted.school_name,
      'school_board', v_inserted.school_board,
      'fee_status', v_inserted.fee_status,
      'last_fee_paid_on', v_inserted.last_fee_paid_on
    ),
    'stats', jsonb_build_object(
      'total_sessions', 0,
      'present_count', 0,
      'absent_count', 0,
      'excused_count', 0,
      'attendance_percentage', null
    ),
    'enrolled_classes', '[]'::jsonb
  );
end;
$$;

create or replace function public.student_portal_lookup(
  p_full_name text,
  p_date_of_birth date,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_norm_name text := private.normalize_name(p_full_name);
  v_phone_digits text := private.normalize_digits(p_phone);
  v_match_count integer;
  v_student public.students%rowtype;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_age integer;
  v_total integer := 0;
  v_present integer := 0;
  v_absent integer := 0;
  v_excused integer := 0;
  v_pct numeric;
  v_classes jsonb := '[]'::jsonb;
begin
  if char_length(v_norm_name) < 2 or p_date_of_birth is null then
    raise exception 'Full name and date of birth are required.' using errcode = '22023';
  end if;

  select count(*)
  into v_match_count
  from public.students s
  where s.deleted_at is null
    and s.active = true
    and private.normalize_name(s.full_name) = v_norm_name
    and s.date_of_birth = p_date_of_birth
    and (
      v_phone_digits = ''
      or private.normalize_digits(s.phone) = v_phone_digits
      or private.normalize_digits(s.guardian_phone) = v_phone_digits
    );

  if v_match_count = 0 then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_match_count > 1 then
    return jsonb_build_object(
      'status', 'needs_phone_disambiguation',
      'message', 'Multiple matching profiles found. Please also enter your registered phone number.'
    );
  end if;

  select s.*
  into v_student
  from public.students s
  where s.deleted_at is null
    and s.active = true
    and private.normalize_name(s.full_name) = v_norm_name
    and s.date_of_birth = p_date_of_birth
    and (
      v_phone_digits = ''
      or private.normalize_digits(s.phone) = v_phone_digits
      or private.normalize_digits(s.guardian_phone) = v_phone_digits
    )
  limit 1;

  v_age := extract(year from age(v_today_ist, v_student.date_of_birth))::integer;

  select
    count(*)::integer,
    count(*) filter (where ar.status = 'present')::integer,
    count(*) filter (where ar.status = 'absent')::integer,
    count(*) filter (where ar.status = 'excused')::integer
  into v_total, v_present, v_absent, v_excused
  from public.attendance_records ar
  join public.attendance_sessions ases on ases.id = ar.session_id
  where ar.student_id = v_student.id
    and ases.status <> 'cancelled';

  if (v_present + v_absent) > 0 then
    v_pct := round((v_present::numeric / (v_present + v_absent)::numeric) * 100, 1);
  else
    v_pct := null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'class_id', c.id,
        'class_name', c.name,
        'location_name', l.name
      )
      order by l.name, c.name
    ),
    '[]'::jsonb
  )
  into v_classes
  from public.class_students cs
  join public.classes c on c.id = cs.class_id and c.active = true
  join public.locations l on l.id = c.location_id and l.active = true
  where cs.student_id = v_student.id
    and cs.active = true;

  return jsonb_build_object(
    'status', 'found',
    'student', jsonb_build_object(
      'id', v_student.id,
      'student_code', v_student.student_code,
      'full_name', v_student.full_name,
      'date_of_birth', v_student.date_of_birth,
      'age_years', v_age,
      'phone', v_student.phone,
      'guardian_name', v_student.guardian_name,
      'guardian_phone', v_student.guardian_phone,
      'address', v_student.address,
      'email', v_student.email,
      'blood_group', v_student.blood_group,
      'school_name', v_student.school_name,
      'school_board', v_student.school_board,
      'fee_status', v_student.fee_status,
      'last_fee_paid_on', v_student.last_fee_paid_on
    ),
    'stats', jsonb_build_object(
      'total_sessions', v_total,
      'present_count', v_present,
      'absent_count', v_absent,
      'excused_count', v_excused,
      'attendance_percentage', v_pct
    ),
    'enrolled_classes', v_classes
  );
end;
$$;

revoke all on function public.register_student(text, date, text, text, text, text, text, text, text, text) from public;
grant execute on function public.register_student(text, date, text, text, text, text, text, text, text, text) to anon, authenticated;

revoke all on function public.student_portal_lookup(text, date, text) from public;
grant execute on function public.student_portal_lookup(text, date, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Staff & Offline Sync RPCs (Authenticated Active Staff Only)
-- ----------------------------------------------------------------------------
create or replace function public.register_device(
  p_device_uuid uuid,
  p_device_name text default null,
  p_app_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := private.current_profile_id();
  v_device public.devices%rowtype;
begin
  if v_profile_id is null then
    raise exception 'Unauthorized: active staff profile required.' using errcode = '42501';
  end if;

  select * into v_device
  from public.devices
  where device_uuid = p_device_uuid
  limit 1;

  if found then
    if not v_device.active then
      return jsonb_build_object(
        'status', 'revoked',
        'device_id', v_device.id,
        'active', false
      );
    end if;

    update public.devices
    set profile_id = v_profile_id,
        device_name = coalesce(nullif(btrim(p_device_name), ''), device_name),
        app_version = coalesce(nullif(btrim(p_app_version), ''), app_version),
        last_seen_at = now()
    where id = v_device.id
    returning * into v_device;
  else
    insert into public.devices (
      device_uuid,
      profile_id,
      device_name,
      app_version,
      last_seen_at
    ) values (
      p_device_uuid,
      v_profile_id,
      nullif(btrim(p_device_name), ''),
      nullif(btrim(p_app_version), ''),
      now()
    )
    returning * into v_device;
  end if;

  return jsonb_build_object(
    'status', 'active',
    'device_id', v_device.id,
    'device_uuid', v_device.device_uuid,
    'active', v_device.active
  );
end;
$$;

create or replace function public.upsert_class_student(
  p_class_id uuid,
  p_student_id uuid,
  p_active boolean,
  p_device_uuid uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := private.current_profile_id();
  v_device_id uuid;
  v_existing public.class_students%rowtype;
  v_result public.class_students%rowtype;
begin
  if v_profile_id is null then
    raise exception 'Unauthorized: active staff profile required.' using errcode = '42501';
  end if;

  if p_device_uuid is not null then
    select id into v_device_id
    from public.devices
    where device_uuid = p_device_uuid and active = true;
    if not found then
      raise exception 'Device is not registered or has been revoked.' using errcode = '42501';
    end if;
  end if;

  if not exists (select 1 from public.classes where id = p_class_id and active = true) then
    raise exception 'Class not found or inactive.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.students where id = p_student_id and deleted_at is null and active = true) then
    raise exception 'Student not found or inactive.' using errcode = '22023';
  end if;

  select * into v_existing
  from public.class_students
  where class_id = p_class_id and student_id = p_student_id;

  insert into public.class_students (
    class_id,
    student_id,
    active,
    enrolled_at,
    removed_at,
    added_by,
    removed_by
  ) values (
    p_class_id,
    p_student_id,
    p_active,
    case when p_active then now() else now() end,
    case when p_active then null else now() end,
    case when p_active then v_profile_id else null end,
    case when p_active then null else v_profile_id end
  )
  on conflict (class_id, student_id) do update
  set active = excluded.active,
      enrolled_at = case when excluded.active and not public.class_students.active then now() else public.class_students.enrolled_at end,
      removed_at = case when excluded.active then null else now() end,
      added_by = case when excluded.active then v_profile_id else public.class_students.added_by end,
      removed_by = case when not excluded.active then v_profile_id else null end
  returning * into v_result;

  insert into public.audit_logs (
    actor_profile_id,
    device_id,
    entity_type,
    entity_id,
    action,
    before_data,
    after_data
  ) values (
    v_profile_id,
    v_device_id,
    'class_student',
    v_result.id,
    case when p_active then 'student_added_to_class' else 'student_removed_from_class' end,
    case when v_existing.id is not null then jsonb_build_object('active', v_existing.active) else null end,
    jsonb_build_object('class_id', p_class_id, 'student_id', p_student_id, 'active', v_result.active)
  );

  return jsonb_build_object(
    'id', v_result.id,
    'class_id', v_result.class_id,
    'student_id', v_result.student_id,
    'active', v_result.active,
    'updated_at', v_result.updated_at
  );
end;
$$;

-- Helper for single atomic attendance sync operation (called by sync_attendance_batch for partial batch success)
create or replace function private.process_single_attendance_op(
  p_profile_id uuid,
  p_role text,
  p_device_id uuid,
  p_op jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op_id uuid := (p_op->>'operation_id')::uuid;
  v_session_id uuid := nullif(p_op->>'session_id', '')::uuid;
  v_location_id uuid := nullif(p_op->>'location_id', '')::uuid;
  v_class_id uuid := nullif(p_op->>'class_id', '')::uuid;
  v_slot_id uuid := nullif(p_op->>'slot_id', '')::uuid;
  v_session_date date := nullif(p_op->>'session_date', '')::date;
  v_starts_at timestamptz := coalesce(nullif(p_op->>'starts_at', '')::timestamptz, now());
  v_is_adhoc boolean := coalesce((p_op->>'is_adhoc')::boolean, false);
  v_student_id uuid := (p_op->>'student_id')::uuid;
  v_status text := p_op->>'status';
  v_expected_version integer := nullif(p_op->>'expected_version', '')::integer;
  v_marked_at timestamptz := coalesce(nullif(p_op->>'marked_at', '')::timestamptz, now());
  v_marked_date_ist date;
  v_existing_op public.processed_operations%rowtype;
  v_session public.attendance_sessions%rowtype;
  v_existing_rec public.attendance_records%rowtype;
  v_new_rec public.attendance_records%rowtype;
  v_coach_id uuid;
  v_resp jsonb;
begin
  if v_op_id is null or v_student_id is null or v_status not in ('present', 'absent', 'excused') then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'INVALID_PAYLOAD',
      'message', 'operation_id, student_id, and valid status are required.'
    );
  end if;

  -- 1. Idempotency check
  select * into v_existing_op
  from public.processed_operations
  where operation_id = v_op_id;

  if found then
    return v_existing_op.response_payload || jsonb_build_object('result_status', 'duplicate');
  end if;

  if v_marked_at > now() + interval '15 minutes' then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'INVALID_TIMESTAMP',
      'message', 'marked_at cannot be in the future.'
    );
  end if;

  v_marked_date_ist := (v_marked_at at time zone 'Asia/Kolkata')::date;

  -- Validate active student
  if not exists (
    select 1 from public.students s
    where s.id = v_student_id and s.deleted_at is null and s.active = true
  ) then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'STUDENT_NOT_FOUND',
      'message', 'Student does not exist or is inactive.'
    );
  end if;

  -- 2. Resolve or create session (supports offline-created sessions & multi-device slot reconciliation)
  if v_session_id is not null then
    select * into v_session from public.attendance_sessions where id = v_session_id;
  end if;

  if v_session.id is null and v_class_id is not null and v_slot_id is not null and v_session_date is not null then
    select * into v_session
    from public.attendance_sessions
    where class_id = v_class_id
      and slot_id = v_slot_id
      and session_date = v_session_date
      and status <> 'cancelled'
    limit 1;
  end if;

  if v_session.id is null then
    if v_location_id is null or v_class_id is null or v_session_date is null then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'SESSION_NOT_FOUND',
        'message', 'Session not found and insufficient fields to create it.'
      );
    end if;

    select id into v_coach_id from public.coaches where profile_id = p_profile_id and active = true limit 1;

    insert into public.attendance_sessions (
      id,
      location_id,
      class_id,
      slot_id,
      session_date,
      starts_at,
      coach_id,
      opened_by,
      device_id,
      status,
      is_adhoc
    ) values (
      coalesce(v_session_id, gen_random_uuid()),
      v_location_id,
      v_class_id,
      v_slot_id,
      v_session_date,
      v_starts_at,
      v_coach_id,
      p_profile_id,
      p_device_id,
      'open',
      v_is_adhoc
    )
    on conflict (class_id, slot_id, session_date) where slot_id is not null and status <> 'cancelled'
    do update set updated_at = now()
    returning * into v_session;
  end if;

  if v_session.status = 'cancelled' then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'SESSION_CANCELLED',
      'message', 'Cannot mark attendance for a cancelled session.'
    );
  end if;

  -- Same-day enforcement for coaches (using IST calendar date when marked)
  if p_role <> 'admin' and v_marked_date_ist <> v_session.session_date then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'CORRECTION_WINDOW_EXPIRED',
      'message', 'Coaches can only mark or edit attendance on the same day.'
    );
  end if;

  -- 3. Lock existing attendance record (if any) for optimistic concurrency & conflict detection
  select * into v_existing_rec
  from public.attendance_records
  where session_id = v_session.id and student_id = v_student_id
  for update;

  if found then
    if v_expected_version is not null and v_expected_version <> v_existing_rec.version then
      v_resp := jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'conflict',
        'error_code', 'VERSION_CONFLICT',
        'record_id', v_existing_rec.id,
        'server_version', v_existing_rec.version,
        'server_status', v_existing_rec.status
      );

      insert into public.processed_operations (operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload)
      values (v_op_id, p_profile_id, p_device_id, 'attendance_record', v_existing_rec.id, 'conflict', v_resp);

      return v_resp;
    end if;

    update public.attendance_records
    set status = v_status,
        marked_by = p_profile_id,
        device_id = p_device_id,
        last_operation_id = v_op_id,
        marked_at = v_marked_at,
        version = v_existing_rec.version + 1
    where id = v_existing_rec.id
    returning * into v_new_rec;

    insert into public.audit_logs (
      actor_profile_id, device_id, entity_type, entity_id, action, before_data, after_data
    ) values (
      p_profile_id, p_device_id, 'attendance_record', v_new_rec.id, 'attendance_updated',
      jsonb_build_object('status', v_existing_rec.status, 'version', v_existing_rec.version),
      jsonb_build_object('status', v_new_rec.status, 'version', v_new_rec.version)
    );
  else
    insert into public.attendance_records (
      session_id,
      student_id,
      status,
      marked_by,
      device_id,
      last_operation_id,
      marked_at,
      version
    ) values (
      v_session.id,
      v_student_id,
      v_status,
      p_profile_id,
      p_device_id,
      v_op_id,
      v_marked_at,
      1
    )
    returning * into v_new_rec;

    insert into public.audit_logs (
      actor_profile_id, device_id, entity_type, entity_id, action, after_data
    ) values (
      p_profile_id, p_device_id, 'attendance_record', v_new_rec.id, 'attendance_marked',
      jsonb_build_object('session_id', v_session.id, 'student_id', v_student_id, 'status', v_new_rec.status, 'version', v_new_rec.version)
    );
  end if;

  v_resp := jsonb_build_object(
    'operation_id', v_op_id,
    'result_status', 'applied',
    'session_id', v_session.id,
    'record_id', v_new_rec.id,
    'version', v_new_rec.version,
    'status', v_new_rec.status,
    'updated_at', v_new_rec.updated_at
  );

  insert into public.processed_operations (
    operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload
  ) values (
    v_op_id, p_profile_id, p_device_id, 'attendance_record', v_new_rec.id, 'applied', v_resp
  );

  insert into public.sync_events (device_id, operation_id, entity_type, result)
  values (p_device_id, v_op_id, 'attendance_record', 'applied');

  return v_resp;
end;
$$;

revoke all on function private.process_single_attendance_op(uuid, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.sync_attendance_batch(
  p_device_uuid uuid,
  p_operations jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := private.current_profile_id();
  v_role text := private.current_role();
  v_device public.devices%rowtype;
  v_op jsonb;
  v_res jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  if v_profile_id is null then
    raise exception 'Unauthorized: active staff profile required.' using errcode = '42501';
  end if;

  if p_device_uuid is null then
    raise exception 'device_uuid is required.' using errcode = '22023';
  end if;

  select * into v_device
  from public.devices
  where device_uuid = p_device_uuid;

  if not found or not v_device.active then
    raise exception 'Device is not registered or has been revoked.' using errcode = '42501';
  end if;

  if p_operations is null or jsonb_typeof(p_operations) <> 'array' then
    raise exception 'p_operations must be a JSON array.' using errcode = '22023';
  end if;

  for v_op in select * from jsonb_array_elements(p_operations)
  loop
    begin
      v_res := private.process_single_attendance_op(v_profile_id, v_role, v_device.id, v_op);
    exception when others then
      v_res := jsonb_build_object(
        'operation_id', nullif(v_op->>'operation_id', ''),
        'result_status', 'rejected',
        'error_code', sqlstate,
        'message', sqlerrm
      );
      insert into public.sync_events (device_id, operation_id, entity_type, result, error_code)
      values (
        v_device.id,
        case
          when (v_op->>'operation_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (v_op->>'operation_id')::uuid
          else null
        end,
        'attendance_record',
        'rejected',
        sqlstate
      );
    end;
    v_results := v_results || jsonb_build_array(v_res);
  end loop;

  update public.devices
  set last_seen_at = now(),
      last_sync_at = now(),
      profile_id = v_profile_id
  where id = v_device.id;

  return jsonb_build_object(
    'device_id', v_device.id,
    'synced_at', now(),
    'results', v_results
  );
end;
$$;

create or replace function public.admin_correct_attendance(
  p_record_id uuid,
  p_new_status text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := private.current_profile_id();
  v_clean_reason text := btrim(coalesce(p_reason, ''));
  v_existing public.attendance_records%rowtype;
  v_updated public.attendance_records%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  if p_new_status not in ('present', 'absent', 'excused') then
    raise exception 'Invalid attendance status.' using errcode = '22023';
  end if;

  if char_length(v_clean_reason) < 3 then
    raise exception 'A correction reason (at least 3 characters) is mandatory.' using errcode = '22023';
  end if;

  select * into v_existing
  from public.attendance_records
  where id = p_record_id
  for update;

  if not found then
    raise exception 'Attendance record not found.' using errcode = 'P0002';
  end if;

  update public.attendance_records
  set status = p_new_status,
      marked_by = v_profile_id,
      marked_at = now(),
      version = v_existing.version + 1
  where id = p_record_id
  returning * into v_updated;

  insert into public.audit_logs (
    actor_profile_id,
    entity_type,
    entity_id,
    action,
    before_data,
    after_data,
    reason
  ) values (
    v_profile_id,
    'attendance_record',
    v_updated.id,
    'admin_attendance_correction',
    jsonb_build_object('status', v_existing.status, 'version', v_existing.version),
    jsonb_build_object('status', v_updated.status, 'version', v_updated.version),
    v_clean_reason
  );

  return jsonb_build_object(
    'id', v_updated.id,
    'status', v_updated.status,
    'version', v_updated.version,
    'updated_at', v_updated.updated_at
  );
end;
$$;

revoke all on function public.register_device(uuid, text, text) from public, anon;
grant execute on function public.register_device(uuid, text, text) to authenticated;

revoke all on function public.upsert_class_student(uuid, uuid, boolean, uuid) from public, anon;
grant execute on function public.upsert_class_student(uuid, uuid, boolean, uuid) to authenticated;

revoke all on function public.sync_attendance_batch(uuid, jsonb) from public, anon;
grant execute on function public.sync_attendance_batch(uuid, jsonb) to authenticated;

revoke all on function public.admin_correct_attendance(uuid, text, text) from public, anon;
grant execute on function public.admin_correct_attendance(uuid, text, text) to authenticated;
