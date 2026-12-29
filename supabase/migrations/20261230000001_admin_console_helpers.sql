-- ============================================================================
-- Migration: 000006 - Admin Console Helpers, Delete Policies & Coach Linking
-- ============================================================================

-- 1. Admin-only DELETE grants & RLS policies (FK RESTRICT protects historical attendance)
grant delete on
  public.locations,
  public.classes,
  public.class_slots,
  public.attendance_sessions
to authenticated;

create policy locations_delete_admin
  on public.locations for delete
  to authenticated
  using ((select private.is_admin()));

create policy classes_delete_admin
  on public.classes for delete
  to authenticated
  using ((select private.is_admin()));

create policy class_slots_delete_admin
  on public.class_slots for delete
  to authenticated
  using ((select private.is_admin()));

create policy attendance_sessions_delete_admin
  on public.attendance_sessions for delete
  to authenticated
  using ((select private.is_admin()));

-- 2. Admin KPI summary RPC: Total Students, Total Classes, Attendance Rate, Fee Collection (%)
create or replace function public.admin_dashboard_kpis()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total_students integer := 0;
  v_total_classes integer := 0;
  v_present integer := 0;
  v_absent integer := 0;
  v_excused integer := 0;
  v_att_rate numeric;
  v_fee_paid integer := 0;
  v_fee_pending integer := 0;
  v_fee_overdue integer := 0;
  v_fee_eligible integer := 0;
  v_fee_pct numeric;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  select
    count(*) filter (where active = true)::integer,
    count(*) filter (where active = true and fee_status = 'paid')::integer,
    count(*) filter (where active = true and fee_status = 'pending')::integer,
    count(*) filter (where active = true and fee_status = 'overdue')::integer,
    count(*) filter (where active = true and fee_status <> 'exempt')::integer
  into v_total_students, v_fee_paid, v_fee_pending, v_fee_overdue, v_fee_eligible
  from public.students
  where deleted_at is null;

  select count(*)::integer
  into v_total_classes
  from public.classes
  where active = true;

  select
    count(*) filter (where ar.status = 'present')::integer,
    count(*) filter (where ar.status = 'absent')::integer,
    count(*) filter (where ar.status = 'excused')::integer
  into v_present, v_absent, v_excused
  from public.attendance_records ar
  join public.attendance_sessions ases on ases.id = ar.session_id
  where ases.status <> 'cancelled';

  if (v_present + v_absent) > 0 then
    v_att_rate := round((v_present::numeric / (v_present + v_absent)::numeric) * 100, 1);
  else
    v_att_rate := null;
  end if;

  if v_fee_eligible > 0 then
    v_fee_pct := round((v_fee_paid::numeric / v_fee_eligible::numeric) * 100, 1);
  else
    v_fee_pct := null;
  end if;

  return jsonb_build_object(
    'total_students', v_total_students,
    'total_classes', v_total_classes,
    'attendance_rate', v_att_rate,
    'present_count', v_present,
    'absent_count', v_absent,
    'excused_count', v_excused,
    'fee_collection_pct', v_fee_pct,
    'fee_paid_count', v_fee_paid,
    'fee_pending_count', v_fee_pending,
    'fee_overdue_count', v_fee_overdue,
    'fee_eligible_count', v_fee_eligible
  );
end;
$$;

-- 3. Link a manually created Supabase Auth user as a Coach by email
create or replace function public.admin_link_coach_by_email(
  p_email text,
  p_full_name text,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_profile_id uuid := private.current_profile_id();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_auth_user_id uuid;
  v_existing_sp public.staff_profiles%rowtype;
  v_profile public.staff_profiles%rowtype;
  v_coach public.coaches%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  if v_email = '' or char_length(v_name) < 2 then
    raise exception 'Valid email and full name are required.' using errcode = '22023';
  end if;

  select id into v_auth_user_id
  from auth.users
  where lower(email) = v_email
  limit 1;

  if v_auth_user_id is null then
    raise exception 'No Auth user found for %. Create the user in Supabase Dashboard -> Authentication -> Users first.', v_email
      using errcode = 'P0002';
  end if;

  select * into v_existing_sp
  from public.staff_profiles
  where auth_user_id = v_auth_user_id;

  if found and v_existing_sp.role = 'admin' then
    raise exception 'That email belongs to an administrator account and cannot be converted to coach.' using errcode = '22023';
  end if;

  insert into public.staff_profiles (auth_user_id, role, full_name, email, phone, active)
  values (v_auth_user_id, 'coach', v_name, v_email, v_phone, true)
  on conflict (auth_user_id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone = coalesce(excluded.phone, public.staff_profiles.phone),
        active = true
  returning * into v_profile;

  insert into public.coaches (profile_id, full_name, phone, email, active)
  values (v_profile.id, v_name, v_phone, v_email, true)
  on conflict (profile_id) do update
    set full_name = excluded.full_name,
        phone = coalesce(excluded.phone, public.coaches.phone),
        email = excluded.email,
        active = true
  returning * into v_coach;

  insert into public.audit_logs (
    actor_profile_id, entity_type, entity_id, action, after_data
  ) values (
    v_admin_profile_id, 'coach', v_coach.id, 'coach_linked',
    jsonb_build_object('coach_code', v_coach.coach_code, 'full_name', v_coach.full_name, 'email', v_coach.email)
  );

  return jsonb_build_object(
    'id', v_coach.id,
    'profile_id', v_coach.profile_id,
    'coach_code', v_coach.coach_code,
    'full_name', v_coach.full_name,
    'email', v_coach.email,
    'phone', v_coach.phone,
    'active', v_coach.active
  );
end;
$$;

-- 4. Toggle coach + linked staff_profile active flag atomically
create or replace function public.admin_set_coach_active(
  p_coach_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_profile_id uuid := private.current_profile_id();
  v_coach public.coaches%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  update public.coaches
  set active = p_active
  where id = p_coach_id
  returning * into v_coach;

  if not found then
    raise exception 'Coach not found.' using errcode = 'P0002';
  end if;

  if v_coach.profile_id is not null then
    update public.staff_profiles
    set active = p_active
    where id = v_coach.profile_id
      and role = 'coach';
  end if;

  insert into public.audit_logs (
    actor_profile_id, entity_type, entity_id, action, after_data
  ) values (
    v_admin_profile_id, 'coach', v_coach.id,
    case when p_active then 'coach_activated' else 'coach_deactivated' end,
    jsonb_build_object('coach_code', v_coach.coach_code, 'active', v_coach.active)
  );

  return jsonb_build_object('id', v_coach.id, 'active', v_coach.active);
end;
$$;

revoke all on function public.admin_dashboard_kpis() from public, anon;
grant execute on function public.admin_dashboard_kpis() to authenticated;

revoke all on function public.admin_link_coach_by_email(text, text, text) from public, anon;
grant execute on function public.admin_link_coach_by_email(text, text, text) to authenticated;

revoke all on function public.admin_set_coach_active(uuid, boolean) from public, anon;
grant execute on function public.admin_set_coach_active(uuid, boolean) to authenticated;
