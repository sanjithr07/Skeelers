-- ============================================================================
-- Migration: 000012 - Monthly Student Fee Ledger & Admin Dashboard KPIs
-- Separates monthly fee records into public.student_monthly_fees so admins can
-- manage fees per student per month, while keeping Overview KPIs and the
-- Student Portal reflecting the current IST calendar month.
-- ============================================================================

create table if not exists public.student_monthly_fees (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  fee_month date not null check (extract(day from fee_month) = 1),
  status text not null default 'pending' check (
    status in ('paid', 'pending', 'overdue', 'exempt')
  ),
  amount numeric(10, 2) check (amount is null or amount >= 0),
  paid_on date,
  payment_method text,
  notes text,
  recorded_by uuid references public.staff_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, fee_month)
);

create index if not exists student_monthly_fees_month_idx
  on public.student_monthly_fees (fee_month, status);

create index if not exists student_monthly_fees_student_idx
  on public.student_monthly_fees (student_id, fee_month desc);

drop trigger if exists student_monthly_fees_set_updated_at on public.student_monthly_fees;
create trigger student_monthly_fees_set_updated_at
  before update on public.student_monthly_fees
  for each row execute function private.set_updated_at();

alter table public.student_monthly_fees enable row level security;

grant select, insert, update, delete on public.student_monthly_fees to authenticated;

drop policy if exists student_monthly_fees_admin_select on public.student_monthly_fees;
create policy student_monthly_fees_admin_select
  on public.student_monthly_fees for select
  to authenticated
  using ((select private.is_admin()));

drop policy if exists student_monthly_fees_admin_insert on public.student_monthly_fees;
create policy student_monthly_fees_admin_insert
  on public.student_monthly_fees for insert
  to authenticated
  with check ((select private.is_admin()));

drop policy if exists student_monthly_fees_admin_update on public.student_monthly_fees;
create policy student_monthly_fees_admin_update
  on public.student_monthly_fees for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists student_monthly_fees_admin_delete on public.student_monthly_fees;
create policy student_monthly_fees_admin_delete
  on public.student_monthly_fees for delete
  to authenticated
  using ((select private.is_admin()));

-- Backfill existing fee statuses into monthly ledger rows
insert into public.student_monthly_fees (
  student_id,
  fee_month,
  status,
  paid_on,
  notes
)
select
  s.id,
  date_trunc('month', coalesce(s.last_fee_paid_on, (now() at time zone 'Asia/Kolkata')::date))::date,
  s.fee_status,
  s.last_fee_paid_on,
  s.fee_notes
from public.students s
where s.deleted_at is null
  and (
    s.fee_status <> 'pending'
    or s.last_fee_paid_on is not null
    or nullif(btrim(coalesce(s.fee_notes, '')), '') is not null
  )
on conflict (student_id, fee_month) do nothing;

-- Admin RPC: Upsert a student's fee record for a specific month
create or replace function public.admin_upsert_student_fee(
  p_student_id uuid,
  p_fee_month date,
  p_status text,
  p_paid_on date default null,
  p_amount numeric default null,
  p_payment_method text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_month date := date_trunc('month', p_fee_month)::date;
  v_curr_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_paid_on date := p_paid_on;
  v_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_existing public.student_monthly_fees%rowtype;
  v_saved public.student_monthly_fees%rowtype;
  v_latest_paid date;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  if p_student_id is null or v_month is null then
    raise exception 'Student ID and fee month are required.' using errcode = '22023';
  end if;

  if p_status not in ('paid', 'pending', 'overdue', 'exempt') then
    raise exception 'Invalid fee status: %', p_status using errcode = '22023';
  end if;

  if p_amount is not null and p_amount < 0 then
    raise exception 'Fee amount cannot be negative.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.students s where s.id = p_student_id and s.deleted_at is null
  ) then
    raise exception 'Student not found.' using errcode = 'P0002';
  end if;

  v_profile_id := private.current_profile_id();

  if p_status = 'paid' and v_paid_on is null then
    v_paid_on := v_today;
  elsif p_status <> 'paid' then
    v_paid_on := null;
  end if;

  select * into v_existing
  from public.student_monthly_fees
  where student_id = p_student_id and fee_month = v_month
  for update;

  insert into public.student_monthly_fees (
    student_id,
    fee_month,
    status,
    amount,
    paid_on,
    payment_method,
    notes,
    recorded_by
  ) values (
    p_student_id,
    v_month,
    p_status,
    p_amount,
    v_paid_on,
    v_method,
    v_notes,
    v_profile_id
  )
  on conflict (student_id, fee_month) do update
  set status = excluded.status,
      amount = excluded.amount,
      paid_on = excluded.paid_on,
      payment_method = excluded.payment_method,
      notes = excluded.notes,
      recorded_by = excluded.recorded_by,
      updated_at = now()
  returning * into v_saved;

  select max(paid_on)
  into v_latest_paid
  from public.student_monthly_fees
  where student_id = p_student_id
    and status = 'paid'
    and paid_on is not null;

  if v_month = v_curr_month then
    update public.students
    set fee_status = v_saved.status,
        last_fee_paid_on = v_latest_paid,
        fee_notes = v_saved.notes
    where id = p_student_id;
  else
    update public.students
    set last_fee_paid_on = v_latest_paid
    where id = p_student_id;
  end if;

  insert into public.audit_logs (
    actor_profile_id,
    entity_type,
    entity_id,
    action,
    before_data,
    after_data
  ) values (
    v_profile_id,
    'student_fee',
    v_saved.id,
    case when v_existing.id is null then 'fee_recorded' else 'fee_updated' end,
    case when v_existing.id is null then null else jsonb_build_object(
      'student_id', v_existing.student_id,
      'fee_month', v_existing.fee_month,
      'status', v_existing.status,
      'amount', v_existing.amount,
      'paid_on', v_existing.paid_on,
      'payment_method', v_existing.payment_method
    ) end,
    jsonb_build_object(
      'student_id', v_saved.student_id,
      'fee_month', v_saved.fee_month,
      'status', v_saved.status,
      'amount', v_saved.amount,
      'paid_on', v_saved.paid_on,
      'payment_method', v_saved.payment_method
    )
  );

  return to_jsonb(v_saved);
end;
$$;

revoke all on function public.admin_upsert_student_fee(uuid, date, text, date, numeric, text, text) from public, anon, authenticated;
grant execute on function public.admin_upsert_student_fee(uuid, date, text, date, numeric, text, text) to authenticated;

-- Update Student Portal payload to report the current IST month's fee status
create or replace function private.build_student_portal_payload(p_student public.students)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_curr_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_age integer;
  v_total integer := 0;
  v_present integer := 0;
  v_absent integer := 0;
  v_excused integer := 0;
  v_pct numeric;
  v_curr_fee_status text := 'pending';
  v_last_paid date;
  v_classes jsonb := '[]'::jsonb;
begin
  v_age := extract(year from age(v_today_ist, p_student.date_of_birth))::integer;

  select coalesce(
    (select smf.status from public.student_monthly_fees smf where smf.student_id = p_student.id and smf.fee_month = v_curr_month limit 1),
    'pending'
  ) into v_curr_fee_status;

  select coalesce(
    (select max(smf.paid_on) from public.student_monthly_fees smf where smf.student_id = p_student.id and smf.status = 'paid'),
    p_student.last_fee_paid_on
  ) into v_last_paid;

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
    'enrolled_classes', v_classes
  );
end;
$$;

revoke all on function private.build_student_portal_payload(public.students) from public, anon, authenticated;

-- Update Admin Dashboard KPIs to compute monthly Fee Collection (%) from student_monthly_fees
drop function if exists public.admin_dashboard_kpis();
create or replace function public.admin_dashboard_kpis(
  p_fee_month date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee_month date := date_trunc('month', coalesce(p_fee_month, (now() at time zone 'Asia/Kolkata')::date))::date;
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
  v_location_breakdown jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  select
    count(*)::integer,
    count(*) filter (where coalesce(smf.status, 'pending') = 'paid')::integer,
    count(*) filter (where coalesce(smf.status, 'pending') = 'pending')::integer,
    count(*) filter (where coalesce(smf.status, 'pending') = 'overdue')::integer,
    count(*) filter (where coalesce(smf.status, 'pending') <> 'exempt')::integer
  into v_total_students, v_fee_paid, v_fee_pending, v_fee_overdue, v_fee_eligible
  from public.students s
  left join public.student_monthly_fees smf
    on smf.student_id = s.id and smf.fee_month = v_fee_month
  where s.deleted_at is null
    and s.active = true;

  select count(*)::integer
  into v_total_classes
  from public.class_slots cs
  join public.classes c on c.id = cs.class_id and c.active = true
  join public.locations l on l.id = c.location_id and l.active = true
  where cs.active = true;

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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'location_id', loc_stats.id,
        'location_code', loc_stats.code,
        'location_name', loc_stats.name,
        'active', loc_stats.active,
        'classes_count', loc_stats.classes_count,
        'students_count', loc_stats.students_count,
        'present_count', loc_stats.present_count,
        'absent_count', loc_stats.absent_count,
        'excused_count', loc_stats.excused_count,
        'attendance_rate', case
          when (loc_stats.present_count + loc_stats.absent_count) > 0
            then round((loc_stats.present_count::numeric / (loc_stats.present_count + loc_stats.absent_count)::numeric) * 100, 1)
          else null
        end
      )
      order by loc_stats.active desc, loc_stats.name asc
    ),
    '[]'::jsonb
  )
  into v_location_breakdown
  from (
    select
      l.id,
      l.code,
      l.name,
      l.active,
      coalesce(cls_agg.classes_count, 0) as classes_count,
      coalesce(stu_agg.students_count, 0) as students_count,
      coalesce(att_agg.present_count, 0) as present_count,
      coalesce(att_agg.absent_count, 0) as absent_count,
      coalesce(att_agg.excused_count, 0) as excused_count
    from public.locations l
    left join (
      select c.location_id, count(*)::integer as classes_count
      from public.class_slots cs
      join public.classes c on c.id = cs.class_id and c.active = true
      where cs.active = true
      group by c.location_id
    ) cls_agg on cls_agg.location_id = l.id
    left join (
      select c.location_id, count(distinct cs.student_id)::integer as students_count
      from public.class_students cs
      join public.classes c on c.id = cs.class_id and c.active = true
      join public.students s on s.id = cs.student_id and s.deleted_at is null and s.active = true
      where cs.active = true
      group by c.location_id
    ) stu_agg on stu_agg.location_id = l.id
    left join (
      select
        ases.location_id,
        count(*) filter (where ar.status = 'present')::integer as present_count,
        count(*) filter (where ar.status = 'absent')::integer as absent_count,
        count(*) filter (where ar.status = 'excused')::integer as excused_count
      from public.attendance_records ar
      join public.attendance_sessions ases on ases.id = ar.session_id
      where ases.status <> 'cancelled'
      group by ases.location_id
    ) att_agg on att_agg.location_id = l.id
    where l.active = true
       or coalesce(stu_agg.students_count, 0) > 0
       or coalesce(att_agg.present_count, 0) + coalesce(att_agg.absent_count, 0) > 0
  ) loc_stats;

  return jsonb_build_object(
    'fee_month', v_fee_month,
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
    'fee_eligible_count', v_fee_eligible,
    'location_breakdown', v_location_breakdown
  );
end;
$$;

revoke all on function public.admin_dashboard_kpis(date) from public, anon, authenticated;
grant execute on function public.admin_dashboard_kpis(date) to authenticated;
