-- ============================================================================
-- Migration: 000005 - Server-Backed Student Portal Sessions (Opaque Token Hash)
-- Replaces client-side PII caching with opaque random session tokens whose
-- SHA-256 hashes are stored in RLS-protected student_portal_sessions.
-- ============================================================================

create table if not exists public.student_portal_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists student_portal_sessions_student_id_idx
  on public.student_portal_sessions (student_id);

create index if not exists student_portal_sessions_expires_at_idx
  on public.student_portal_sessions (expires_at)
  where revoked_at is null;

alter table public.student_portal_sessions enable row level security;
revoke all on public.student_portal_sessions from public, anon, authenticated;
grant select on public.student_portal_sessions to authenticated;

create policy student_portal_sessions_select_admin
  on public.student_portal_sessions for select
  to authenticated
  using ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- Private helpers: token hashing, session issuance, and shared payload builder
-- ----------------------------------------------------------------------------
create or replace function private.hash_portal_token(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'utf8'), 'sha256'), 'hex');
$$;

create or replace function private.issue_student_portal_session(p_student_id uuid)
returns table (session_token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires_at timestamptz := now() + interval '7 days';
begin
  delete from public.student_portal_sessions
  where student_id = p_student_id
    and (expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day');

  insert into public.student_portal_sessions (student_id, token_hash, expires_at)
  values (p_student_id, private.hash_portal_token(v_token), v_expires_at);

  session_token := v_token;
  expires_at := v_expires_at;
  return next;
end;
$$;

create or replace function private.build_student_portal_payload(p_student public.students)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_age integer;
  v_total integer := 0;
  v_present integer := 0;
  v_absent integer := 0;
  v_excused integer := 0;
  v_pct numeric;
  v_classes jsonb := '[]'::jsonb;
begin
  v_age := extract(year from age(v_today_ist, p_student.date_of_birth))::integer;

  select
    count(*)::integer,
    count(*) filter (where ar.status = 'present')::integer,
    count(*) filter (where ar.status = 'absent')::integer,
    count(*) filter (where ar.status = 'excused')::integer
  into v_total, v_present, v_absent, v_excused
  from public.attendance_records ar
  join public.attendance_sessions ases on ases.id = ar.session_id
  where ar.student_id = p_student.id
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
  where cs.student_id = p_student.id
    and cs.active = true;

  return jsonb_build_object(
    'student', jsonb_build_object(
      'id', p_student.id,
      'student_code', p_student.student_code,
      'full_name', p_student.full_name,
      'date_of_birth', p_student.date_of_birth,
      'age_years', v_age,
      'phone', p_student.phone,
      'guardian_name', p_student.guardian_name,
      'guardian_phone', p_student.guardian_phone,
      'address', p_student.address,
      'email', p_student.email,
      'blood_group', p_student.blood_group,
      'occupation_status', p_student.occupation_status,
      'school_name', p_student.school_name,
      'school_board', p_student.school_board,
      'college_name', p_student.college_name,
      'fee_status', p_student.fee_status,
      'last_fee_paid_on', p_student.last_fee_paid_on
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

revoke all on function private.hash_portal_token(text) from public, anon, authenticated;
revoke all on function private.issue_student_portal_session(uuid) from public, anon, authenticated;
revoke all on function private.build_student_portal_payload(public.students) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Updated Public Portal RPCs (Issue, Validate, and Revoke Server Sessions)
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
  v_sess record;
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

  select * into v_sess from private.issue_student_portal_session(v_inserted.id);

  return jsonb_build_object(
    'status', 'created',
    'session_token', v_sess.session_token,
    'expires_at', v_sess.expires_at
  ) || private.build_student_portal_payload(v_inserted);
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
  v_phone_key text := private.normalize_phone_key(p_phone);
  v_match_count integer;
  v_student public.students%rowtype;
  v_sess record;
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

  select * into v_sess from private.issue_student_portal_session(v_student.id);

  return jsonb_build_object(
    'status', 'found',
    'session_token', v_sess.session_token,
    'expires_at', v_sess.expires_at
  ) || private.build_student_portal_payload(v_student);
end;
$$;

create or replace function public.student_portal_me(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_token text := btrim(coalesce(p_session_token, ''));
  v_sess public.student_portal_sessions%rowtype;
  v_student public.students%rowtype;
begin
  if char_length(v_clean_token) < 32 then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  select *
  into v_sess
  from public.student_portal_sessions
  where token_hash = private.hash_portal_token(v_clean_token)
    and revoked_at is null
    and expires_at > now()
  limit 1;

  if not found then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  select *
  into v_student
  from public.students
  where id = v_sess.student_id
    and deleted_at is null
    and active = true
  limit 1;

  if not found then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  update public.student_portal_sessions
  set last_used_at = now()
  where id = v_sess.id;

  return jsonb_build_object(
    'status', 'found',
    'expires_at', v_sess.expires_at
  ) || private.build_student_portal_payload(v_student);
end;
$$;

create or replace function public.student_portal_logout(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_token text := btrim(coalesce(p_session_token, ''));
begin
  if char_length(v_clean_token) >= 32 then
    update public.student_portal_sessions
    set revoked_at = now()
    where token_hash = private.hash_portal_token(v_clean_token)
      and revoked_at is null;
  end if;

  return jsonb_build_object('status', 'logged_out');
end;
$$;

revoke all on function public.student_portal_me(text) from public;
grant execute on function public.student_portal_me(text) to anon, authenticated;

revoke all on function public.student_portal_logout(text) from public;
grant execute on function public.student_portal_logout(text) to anon, authenticated;
