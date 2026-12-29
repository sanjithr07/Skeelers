-- ============================================================================
-- Migration: 000013 - Per-Location Fees Overdue Count in Admin Overview KPIs
-- A student enrolled at a location before the current month is counted as
-- overdue if their previous month's fee is not paid/exempt (or if explicitly
-- marked overdue for the current month). Advance payments for future/current
-- months are fully supported in student_monthly_fees.
-- ============================================================================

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
  v_prev_month date := (date_trunc('month', coalesce(p_fee_month, (now() at time zone 'Asia/Kolkata')::date))::date - interval '1 month')::date;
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
        'fees_overdue_count', loc_stats.fees_overdue_count,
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
      coalesce(stu_agg.fees_overdue_count, 0) as fees_overdue_count,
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
      select
        c.location_id,
        count(distinct cs.student_id)::integer as students_count,
        count(distinct cs.student_id) filter (
          where (
            (
              (cs.enrolled_at at time zone 'Asia/Kolkata')::date < v_fee_month
              and coalesce(prev_fee.status, 'pending') not in ('paid', 'exempt')
            )
            or curr_fee.status = 'overdue'
          )
        )::integer as fees_overdue_count
      from public.class_students cs
      join public.classes c on c.id = cs.class_id and c.active = true
      join public.students s on s.id = cs.student_id and s.deleted_at is null and s.active = true
      left join public.student_monthly_fees prev_fee
        on prev_fee.student_id = s.id and prev_fee.fee_month = v_prev_month
      left join public.student_monthly_fees curr_fee
        on curr_fee.student_id = s.id and curr_fee.fee_month = v_fee_month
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
    'prev_fee_month', v_prev_month,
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
