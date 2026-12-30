-- ============================================================================
-- Migration: 000017 - Account Holder DOB & Age-Based Self / Child Rules
-- 1. Stores immutable holder_date_of_birth on public.family_accounts.
-- 2. Tracks student relationship ('self' | 'child') with max-1 'self' index.
-- 3. Enforces age rules in Postgres triggers & INVOKER RPCs:
--    - Account holder < 18: max 1 student profile, relationship='self', DOB locked.
--    - Account holder >= 18: max 1 'self' (DOB locked to holder) + unlimited 'child'.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add holder_date_of_birth to family_accounts & relationship to students
-- ----------------------------------------------------------------------------
alter table public.family_accounts
  add column if not exists holder_date_of_birth date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'family_accounts_holder_dob_chk'
      and conrelid = 'public.family_accounts'::regclass
  ) then
    alter table public.family_accounts
      add constraint family_accounts_holder_dob_chk check (
        holder_date_of_birth is null
        or (
          holder_date_of_birth <= (now() at time zone 'Asia/Kolkata')::date
          and holder_date_of_birth >= date '1920-01-01'
        )
      );
  end if;
end $$;

alter table public.students
  add column if not exists relationship text not null default 'child';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'students_relationship_chk'
      and conrelid = 'public.students'::regclass
  ) then
    alter table public.students
      add constraint students_relationship_chk check (relationship in ('self', 'child'));
  end if;
end $$;

create unique index if not exists students_one_self_per_account_uidx
  on public.students (family_account_id)
  where family_account_id is not null
    and relationship = 'self'
    and deleted_at is null;

drop view if exists public.students_with_age;
create view public.students_with_age
with (security_invoker = true) as
select
  s.*,
  extract(year from age((now() at time zone 'Asia/Kolkata')::date, s.date_of_birth))::integer as age_years
from public.students s
where s.deleted_at is null;

grant select on public.students_with_age to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Harden family_accounts & students Write Guards
-- ----------------------------------------------------------------------------
create or replace function private.guard_family_account_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_jwt_email text;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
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

    if old.holder_date_of_birth is not null and new.holder_date_of_birth is distinct from old.holder_date_of_birth then
      raise exception 'Account date of birth cannot be changed once set. Contact Skeelers Admin if there is a typo.' using errcode = '42501';
    end if;
  end if;

  if new.holder_date_of_birth is not null then
    if new.holder_date_of_birth > v_today_ist or new.holder_date_of_birth < date '1920-01-01' then
      raise exception 'Please enter a valid account date of birth.' using errcode = '22023';
    end if;
  end if;

  new.email := v_jwt_email;
  new.primary_phone := nullif(btrim(coalesce(new.primary_phone, '')), '');
  return new;
end;
$$;

create or replace function private.guard_student_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_holder_dob date;
  v_holder_age integer;
  v_existing_count integer;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or (select private.is_admin()) then
    return new;
  end if;

  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if new.family_account_id is null then
    raise exception 'An account record is required.' using errcode = '42501';
  end if;

  select fa.holder_date_of_birth into v_holder_dob
  from public.family_accounts fa
  where fa.id = new.family_account_id
    and fa.auth_user_id = (select auth.uid())
  limit 1;

  if not found then
    raise exception 'Forbidden: student profile must belong to your account.' using errcode = '42501';
  end if;

  if v_holder_dob is null then
    raise exception 'Please set your account date of birth before registering a student.' using errcode = '22023';
  end if;

  v_holder_age := extract(year from age(v_today_ist, v_holder_dob))::integer;

  if TG_OP = 'INSERT' then
    if v_holder_age < 18 then
      select count(*)::integer into v_existing_count
      from public.students s
      where s.family_account_id = new.family_account_id
        and s.deleted_at is null;

      if v_existing_count >= 1 then
        raise exception 'Under-18 accounts can only register their own student profile.' using errcode = '42501';
      end if;

      new.relationship := 'self';
      new.date_of_birth := v_holder_dob;
    else
      if new.relationship not in ('self', 'child') then
        raise exception 'Relationship must be self or child.' using errcode = '22023';
      end if;

      if new.relationship = 'self' then
        new.date_of_birth := v_holder_dob;
      end if;
    end if;

    -- Force club-controlled fields on self-registration (trg_students_code runs next alphabetically)
    new.student_code := null;
    new.fee_status := 'pending';
    new.last_fee_paid_on := null;
    new.fee_notes := null;
    new.active := true;
    new.deleted_at := null;
  elsif TG_OP = 'UPDATE' then
    if old.deleted_at is not null or not old.active then
      raise exception 'Inactive profiles cannot be edited here. Contact Skeelers Admin.' using errcode = '42501';
    end if;

    if new.id is distinct from old.id
       or new.student_code is distinct from old.student_code
       or new.family_account_id is distinct from old.family_account_id
       or new.relationship is distinct from old.relationship
       or new.fee_status is distinct from old.fee_status
       or new.last_fee_paid_on is distinct from old.last_fee_paid_on
       or new.fee_notes is distinct from old.fee_notes
       or new.active is distinct from old.active
       or new.deleted_at is distinct from old.deleted_at then
      raise exception 'Forbidden: student ID, relationship, fee status, active status, and ownership cannot be changed.' using errcode = '42501';
    end if;

    if (v_holder_age < 18 or old.relationship = 'self') and new.date_of_birth is distinct from old.date_of_birth then
      raise exception 'Date of birth is locked to your account holder date of birth. Contact Skeelers Admin for corrections.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Helper to parse holder_dob safely from JWT metadata & updated INVOKER RPCs
-- ----------------------------------------------------------------------------
create or replace function private.jwt_holder_dob()
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_raw text := nullif(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'holder_dob', '')), '');
  v_dob date;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_raw is null or v_raw !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;

  v_dob := v_raw::date;
  if v_dob > v_today_ist or v_dob < date '1920-01-01' then
    return null;
  end if;
  return v_dob;
exception when others then
  return null;
end;
$$;

revoke all on function private.jwt_holder_dob() from public, anon;
grant execute on function private.jwt_holder_dob() to authenticated;

drop function if exists public.family_ensure_account(text);

create or replace function public.family_ensure_account(
  p_primary_phone text default null,
  p_holder_dob date default null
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
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_dob date := coalesce(p_holder_dob, private.jwt_holder_dob());
  v_existing public.family_accounts%rowtype;
  v_account public.family_accounts%rowtype;
begin
  if v_uid is null or v_email is null then
    raise exception 'Please sign in with a valid email account first.' using errcode = '42501';
  end if;

  if v_dob is not null and (v_dob > v_today_ist or v_dob < date '1920-01-01') then
    raise exception 'Please enter a valid date of birth.' using errcode = '22023';
  end if;

  select * into v_existing
  from public.family_accounts fa
  where fa.auth_user_id = v_uid
  limit 1;

  if not found then
    insert into public.family_accounts (auth_user_id, email, primary_phone, holder_date_of_birth)
    values (v_uid, v_email, v_phone, v_dob)
    returning * into v_account;
  else
    update public.family_accounts
    set email = v_email,
        primary_phone = coalesce(public.family_accounts.primary_phone, v_phone),
        holder_date_of_birth = coalesce(public.family_accounts.holder_date_of_birth, v_dob)
    where id = v_existing.id
    returning * into v_account;
  end if;

  return jsonb_build_object(
    'id', v_account.id,
    'email', v_account.email,
    'primary_phone', v_account.primary_phone,
    'holder_date_of_birth', v_account.holder_date_of_birth
  );
end;
$$;

drop function if exists public.family_register_student(
  text, date, text, text, text, text, text, text, text, text, text, text
);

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
  p_college_name text default null,
  p_relationship text default 'child'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_account_json jsonb;
  v_family_id uuid;
  v_holder_dob date;
  v_holder_age integer;
  v_rel text := lower(btrim(coalesce(p_relationship, 'child')));
  v_effective_dob date;
  v_clean record;
  v_existing record;
  v_inserted public.students%rowtype;
begin
  if v_uid is null or v_jwt_email is null then
    raise exception 'Please sign in with your verified email before registering a student.' using errcode = '42501';
  end if;

  if v_rel not in ('self', 'child') then
    raise exception 'Registration type must be self or child.' using errcode = '22023';
  end if;

  v_account_json := public.family_ensure_account(coalesce(nullif(btrim(coalesce(p_guardian_phone, '')), ''), p_phone), null);
  v_family_id := (v_account_json->>'id')::uuid;
  v_holder_dob := nullif(v_account_json->>'holder_date_of_birth', '')::date;

  if v_holder_dob is null then
    raise exception 'Please set your account date of birth first.' using errcode = '22023';
  end if;

  v_holder_age := extract(year from age(v_today_ist, v_holder_dob))::integer;

  if v_holder_age < 18 then
    if exists (
      select 1 from public.students s
      where s.family_account_id = v_family_id and s.deleted_at is null
    ) then
      raise exception 'Under-18 accounts can only register their own student profile.' using errcode = '42501';
    end if;
    v_rel := 'self';
    v_effective_dob := v_holder_dob;
  else
    if v_rel = 'self' then
      if exists (
        select 1 from public.students s
        where s.family_account_id = v_family_id and s.relationship = 'self' and s.deleted_at is null
      ) then
        raise exception 'Your own skater profile is already registered on this account.' using errcode = '22023';
      end if;
      v_effective_dob := v_holder_dob;
    else
      v_effective_dob := p_date_of_birth;
    end if;
  end if;

  select * into v_clean
  from private.validate_student_profile(
    p_full_name, v_effective_dob, p_address, p_phone, p_guardian_name, p_guardian_phone,
    p_email, p_blood_group, p_occupation_status, p_school_name, p_school_board, p_college_name,
    v_jwt_email
  );

  -- Check duplicate within own account first
  select s.id, s.student_code
  into v_existing
  from public.students s
  where s.family_account_id = v_family_id
    and s.deleted_at is null
    and private.normalize_name(s.full_name) = private.normalize_name(v_clean.full_name)
    and s.date_of_birth = v_effective_dob
    and private.normalize_phone_key(coalesce(nullif(btrim(s.guardian_phone), ''), s.phone, '')) = v_clean.primary_key
  limit 1;

  if found then
    return jsonb_build_object(
      'status', 'duplicate',
      'message', 'This student is already registered under your account.',
      'student_code', v_existing.student_code
    );
  end if;

  begin
    insert into public.students (
      family_account_id,
      relationship,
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
      v_rel,
      v_clean.full_name,
      v_effective_dob,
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
      'message', 'A student with the same name, date of birth, and phone number is already registered under another account. Please sign in with that email or contact Skeelers Admin.'
    );
  end;

  return jsonb_build_object(
    'status', 'created',
    'student', jsonb_build_object(
      'id', v_inserted.id,
      'student_code', v_inserted.student_code,
      'relationship', v_inserted.relationship,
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
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_existing public.students%rowtype;
  v_holder_dob date;
  v_holder_age integer;
  v_effective_dob date;
  v_clean record;
  v_updated public.students%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Student ID is required.' using errcode = '22023';
  end if;

  select s.*
  into v_existing
  from public.students s
  join public.family_accounts fa on fa.id = s.family_account_id
  where s.id = p_student_id
    and s.deleted_at is null
    and fa.auth_user_id = v_uid
  limit 1;

  -- Re-fetch holder_dob explicitly for clarity
  select fa.holder_date_of_birth into v_holder_dob
  from public.family_accounts fa
  where fa.auth_user_id = v_uid
  limit 1;

  if v_existing.id is null then
    raise exception 'Student profile not found under your account.' using errcode = '42501';
  end if;

  if not v_existing.active then
    raise exception 'Inactive profiles cannot be edited here. Contact Skeelers Admin.' using errcode = '42501';
  end if;

  v_holder_age := case when v_holder_dob is null then null else extract(year from age(v_today_ist, v_holder_dob))::integer end;

  if (v_holder_age is not null and v_holder_age < 18) or v_existing.relationship = 'self' then
    v_effective_dob := v_existing.date_of_birth;
  else
    v_effective_dob := p_date_of_birth;
  end if;

  select * into v_clean
  from private.validate_student_profile(
    p_full_name, v_effective_dob, p_address, p_phone, p_guardian_name, p_guardian_phone,
    p_email, p_blood_group, p_occupation_status, p_school_name, p_school_board, p_college_name,
    v_jwt_email
  );

  begin
    update public.students
    set full_name = v_clean.full_name,
        date_of_birth = v_effective_dob,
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
      'relationship', v_updated.relationship,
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
  v_jwt_dob date := private.jwt_holder_dob();
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_curr_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_account public.family_accounts%rowtype;
  v_holder_age integer;
  v_is_adult boolean;
  v_has_self boolean := false;
  v_children_count integer := 0;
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

  -- Bootstrap or backfill family_accounts row cleanly from signup JWT metadata when available
  if v_jwt_dob is not null or exists (select 1 from public.family_accounts fa where fa.auth_user_id = v_uid) then
    perform public.family_ensure_account(null, v_jwt_dob);
  end if;

  select * into v_account
  from public.family_accounts fa
  where fa.auth_user_id = v_uid
  limit 1;

  v_holder_age := case
    when v_account.holder_date_of_birth is null then null
    else extract(year from age(v_today_ist, v_account.holder_date_of_birth))::integer
  end;
  v_is_adult := case when v_holder_age is null then null else (v_holder_age >= 18) end;

  if v_account.id is not null then
    for v_rec in
      select
        s.*,
        extract(year from age(v_today_ist, s.date_of_birth))::integer as age_years
      from public.students s
      where s.family_account_id = v_account.id
        and s.deleted_at is null
      order by case when s.relationship = 'self' then 0 else 1 end, s.active desc, s.student_code asc
    loop
      v_children_count := v_children_count + 1;
      if v_rec.relationship = 'self' then
        v_has_self := true;
      end if;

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
            'relationship', v_rec.relationship,
            'dob_locked', (coalesce(v_is_adult, false) = false or v_rec.relationship = 'self'),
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
  end if;

  return jsonb_build_object(
    'status', case when v_children_count > 0 then 'ok' else 'no_students' end,
    'account', jsonb_build_object(
      'id', v_account.id,
      'email', coalesce(v_jwt_email, v_account.email),
      'primary_phone', v_account.primary_phone,
      'holder_date_of_birth', v_account.holder_date_of_birth,
      'holder_age_years', v_holder_age,
      'is_adult', v_is_adult,
      'has_self_profile', v_has_self,
      'can_register_self', case
        when v_is_adult is null then false
        when v_is_adult then not v_has_self
        else v_children_count = 0
      end,
      'can_register_child', coalesce(v_is_adult, false)
    ),
    'current_fee_month', v_curr_month,
    'children', v_children
  );
end;
$$;

revoke all on function public.family_ensure_account(text, date) from public, anon;
grant execute on function public.family_ensure_account(text, date) to authenticated;

revoke all on function public.family_register_student(
  text, date, text, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.family_register_student(
  text, date, text, text, text, text, text, text, text, text, text, text, text
) to authenticated;

revoke all on function public.family_update_student(
  uuid, text, date, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.family_update_student(
  uuid, text, date, text, text, text, text, text, text, text, text, text, text
) to authenticated;

revoke all on function public.family_portal_dashboard() from public, anon;
grant execute on function public.family_portal_dashboard() to authenticated;
