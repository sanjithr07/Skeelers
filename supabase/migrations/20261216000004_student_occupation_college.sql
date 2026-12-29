-- ============================================================================
-- Migration: 000004 - Student Occupation Status (School/College/Working/Other)
-- Adds occupation_status and college_name, refreshes students_with_age view,
-- and updates register_student + student_portal_lookup RPCs.
-- ============================================================================

alter table public.students
  add column if not exists occupation_status text,
  add column if not exists college_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'students_occupation_status_chk'
      and conrelid = 'public.students'::regclass
  ) then
    alter table public.students
      add constraint students_occupation_status_chk
      check (
        occupation_status is null
        or occupation_status in ('School', 'College', 'Working', 'Other')
      );
  end if;
end $$;

drop view if exists public.students_with_age;
create view public.students_with_age
with (security_invoker = true) as
select
  s.*,
  extract(year from age((now() at time zone 'Asia/Kolkata')::date, s.date_of_birth))::integer as age_years
from public.students s
where s.deleted_at is null;

grant select on public.students_with_age to authenticated;

-- Drop old 10-arg signature so PostgREST does not see ambiguous overloads
drop function if exists public.register_student(text, date, text, text, text, text, text, text, text, text);

create or replace function public.register_student(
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
  v_occupation text := case lower(btrim(coalesce(p_occupation_status, '')))
    when '' then null
    when 'school' then 'School'
    when 'college' then 'College'
    when 'working' then 'Working'
    when 'other' then 'Other'
    else btrim(p_occupation_status)
  end;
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
  v_school_name text;
  v_school_board text;
  v_college_name text;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_age integer;
  v_primary_key text;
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

  if v_occupation = 'School' then
    if v_raw_school_name is null or v_raw_school_board is null then
      raise exception 'School name and school board are required when School is selected.' using errcode = '22023';
    end if;
    v_school_name := v_raw_school_name;
    v_school_board := v_raw_school_board;
    v_college_name := null;
  elsif v_occupation = 'College' then
    if v_raw_college_name is null then
      raise exception 'College name is required when College is selected.' using errcode = '22023';
    end if;
    v_school_name := null;
    v_school_board := null;
    v_college_name := v_raw_college_name;
  elsif v_occupation in ('Working', 'Other') then
    v_school_name := null;
    v_school_board := null;
    v_college_name := null;
  else
    v_school_name := v_raw_school_name;
    v_school_board := v_raw_school_board;
    v_college_name := v_raw_college_name;
  end if;

  v_primary_key := private.normalize_phone_key(coalesce(v_guardian_phone, v_phone));
  if char_length(v_primary_key) < 7 then
    raise exception 'Please enter a valid contact phone number.' using errcode = '22023';
  end if;

  select id, student_code, full_name
  into v_existing
  from public.students s
  where s.deleted_at is null
    and private.normalize_name(s.full_name) = lower(v_name)
    and s.date_of_birth = p_date_of_birth
    and private.normalize_phone_key(coalesce(nullif(btrim(s.guardian_phone), ''), s.phone, '')) = v_primary_key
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
    occupation_status,
    school_name,
    school_board,
    college_name
  ) values (
    v_name,
    p_date_of_birth,
    v_phone,
    v_guardian_name,
    v_guardian_phone,
    v_address,
    v_email,
    v_blood_group,
    v_occupation,
    v_school_name,
    v_school_board,
    v_college_name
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
      'occupation_status', v_inserted.occupation_status,
      'school_name', v_inserted.school_name,
      'school_board', v_inserted.school_board,
      'college_name', v_inserted.college_name,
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

revoke all on function public.register_student(text, date, text, text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.register_student(text, date, text, text, text, text, text, text, text, text, text, text) to anon, authenticated;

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
  v_phone_key text := private.normalize_phone_key(p_phone);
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
      v_phone_key = ''
      or private.normalize_phone_key(s.phone) = v_phone_key
      or private.normalize_phone_key(s.guardian_phone) = v_phone_key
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
      v_phone_key = ''
      or private.normalize_phone_key(s.phone) = v_phone_key
      or private.normalize_phone_key(s.guardian_phone) = v_phone_key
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
      'occupation_status', v_student.occupation_status,
      'school_name', v_student.school_name,
      'school_board', v_student.school_board,
      'college_name', v_student.college_name,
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
