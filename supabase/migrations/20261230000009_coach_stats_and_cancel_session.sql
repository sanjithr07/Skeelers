-- ============================================================================
-- Migration: 000014 - Coach Monthly Stats RPC & Session Cancellation Support
-- 1. public.coach_monthly_stats(p_month) lets coaches view monthly attendance
--    rate, overdue fee counts, and total classes broken down by location and
--    individual time slots.
-- 2. public.set_attendance_session_cancelled(...) lets coaches/admins mark a
--    scheduled class slot on a date as cancelled/suspended (or restore it)
--    within the 2-day coach edit window.
-- ============================================================================

create or replace function public.coach_monthly_stats(
  p_month date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date;
  v_month_end date := (date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date + interval '1 month' - interval '1 day')::date;
  v_prev_month date := (date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date - interval '1 month')::date;
  v_present integer := 0;
  v_absent integer := 0;
  v_excused integer := 0;
  v_att_rate numeric;
  v_fees_overdue integer := 0;
  v_weekly_slots integer := 0;
  v_scheduled_classes integer := 0;
  v_sessions_held integer := 0;
  v_sessions_cancelled integer := 0;
  v_locations jsonb := '[]'::jsonb;
  v_slots jsonb := '[]'::jsonb;
begin
  if not private.is_staff() then
    raise exception 'Forbidden: active staff access required.' using errcode = '42501';
  end if;

  -- Overall monthly attendance (excluding cancelled sessions)
  select
    count(*) filter (where ar.status = 'present')::integer,
    count(*) filter (where ar.status = 'absent')::integer,
    count(*) filter (where ar.status = 'excused')::integer
  into v_present, v_absent, v_excused
  from public.attendance_records ar
  join public.attendance_sessions ases on ases.id = ar.session_id
  where ases.session_date between v_month and v_month_end
    and ases.status <> 'cancelled';

  if (v_present + v_absent) > 0 then
    v_att_rate := round((v_present::numeric / (v_present + v_absent)::numeric) * 100, 1);
  else
    v_att_rate := null;
  end if;

  -- Distinct enrolled students with overdue fees for the selected month
  select
    count(distinct cs.student_id) filter (
      where (
        (
          (cs.enrolled_at at time zone 'Asia/Kolkata')::date < v_month
          and coalesce(prev_fee.status, 'pending') not in ('paid', 'exempt')
        )
        or curr_fee.status = 'overdue'
      )
    )::integer
  into v_fees_overdue
  from public.class_students cs
  join public.classes c on c.id = cs.class_id and c.active = true
  join public.locations l on l.id = c.location_id and l.active = true
  join public.students s on s.id = cs.student_id and s.deleted_at is null and s.active = true
  left join public.student_monthly_fees prev_fee
    on prev_fee.student_id = s.id and prev_fee.fee_month = v_prev_month
  left join public.student_monthly_fees curr_fee
    on curr_fee.student_id = s.id and curr_fee.fee_month = v_month
  where cs.active = true;

  -- Overall scheduled weekly slots and scheduled occurrences during v_month
  with month_days as (
    select extract(isodow from gs)::integer as iso_dow, count(*)::integer as day_count
    from generate_series(v_month, v_month_end, interval '1 day') gs
    group by extract(isodow from gs)::integer
  )
  select
    count(cs.id)::integer,
    coalesce(sum(md.day_count), 0)::integer
  into v_weekly_slots, v_scheduled_classes
  from public.class_slots cs
  join public.classes c on c.id = cs.class_id and c.active = true
  join public.locations l on l.id = c.location_id and l.active = true
  left join month_days md on md.iso_dow = cs.day_of_week
  where cs.active = true;

  select
    count(*) filter (where ases.status <> 'cancelled')::integer,
    count(*) filter (where ases.status = 'cancelled')::integer
  into v_sessions_held, v_sessions_cancelled
  from public.attendance_sessions ases
  where ases.session_date between v_month and v_month_end;

  -- Per-location breakdown for v_month
  with month_days as (
    select extract(isodow from gs)::integer as iso_dow, count(*)::integer as day_count
    from generate_series(v_month, v_month_end, interval '1 day') gs
    group by extract(isodow from gs)::integer
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'location_id', loc_stats.id,
        'location_code', loc_stats.code,
        'location_name', loc_stats.name,
        'weekly_slots_count', loc_stats.weekly_slots_count,
        'scheduled_classes_count', loc_stats.scheduled_classes_count,
        'sessions_held_count', loc_stats.sessions_held_count,
        'sessions_cancelled_count', loc_stats.sessions_cancelled_count,
        'students_count', loc_stats.students_count,
        'fees_overdue_count', loc_stats.fees_overdue_count,
        'present_count', loc_stats.present_count,
        'absent_count', loc_stats.absent_count,
        'attendance_rate', case
          when (loc_stats.present_count + loc_stats.absent_count) > 0
            then round((loc_stats.present_count::numeric / (loc_stats.present_count + loc_stats.absent_count)::numeric) * 100, 1)
          else null
        end
      )
      order by loc_stats.name asc
    ),
    '[]'::jsonb
  )
  into v_locations
  from (
    select
      l.id,
      l.code,
      l.name,
      coalesce(slot_agg.weekly_slots_count, 0) as weekly_slots_count,
      coalesce(slot_agg.scheduled_classes_count, 0) as scheduled_classes_count,
      coalesce(ses_agg.sessions_held_count, 0) as sessions_held_count,
      coalesce(ses_agg.sessions_cancelled_count, 0) as sessions_cancelled_count,
      coalesce(stu_agg.students_count, 0) as students_count,
      coalesce(stu_agg.fees_overdue_count, 0) as fees_overdue_count,
      coalesce(att_agg.present_count, 0) as present_count,
      coalesce(att_agg.absent_count, 0) as absent_count
    from public.locations l
    left join (
      select
        c.location_id,
        count(cs.id)::integer as weekly_slots_count,
        coalesce(sum(md.day_count), 0)::integer as scheduled_classes_count
      from public.class_slots cs
      join public.classes c on c.id = cs.class_id and c.active = true
      left join month_days md on md.iso_dow = cs.day_of_week
      where cs.active = true
      group by c.location_id
    ) slot_agg on slot_agg.location_id = l.id
    left join (
      select
        ases.location_id,
        count(*) filter (where ases.status <> 'cancelled')::integer as sessions_held_count,
        count(*) filter (where ases.status = 'cancelled')::integer as sessions_cancelled_count
      from public.attendance_sessions ases
      where ases.session_date between v_month and v_month_end
      group by ases.location_id
    ) ses_agg on ses_agg.location_id = l.id
    left join (
      select
        c.location_id,
        count(distinct cs.student_id)::integer as students_count,
        count(distinct cs.student_id) filter (
          where (
            (
              (cs.enrolled_at at time zone 'Asia/Kolkata')::date < v_month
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
        on curr_fee.student_id = s.id and curr_fee.fee_month = v_month
      where cs.active = true
      group by c.location_id
    ) stu_agg on stu_agg.location_id = l.id
    left join (
      select
        ases.location_id,
        count(*) filter (where ar.status = 'present')::integer as present_count,
        count(*) filter (where ar.status = 'absent')::integer as absent_count
      from public.attendance_records ar
      join public.attendance_sessions ases on ases.id = ar.session_id
      where ases.session_date between v_month and v_month_end
        and ases.status <> 'cancelled'
      group by ases.location_id
    ) att_agg on att_agg.location_id = l.id
    where l.active = true
  ) loc_stats;

  -- Per time-slot breakdown for v_month
  with month_days as (
    select extract(isodow from gs)::integer as iso_dow, count(*)::integer as day_count
    from generate_series(v_month, v_month_end, interval '1 day') gs
    group by extract(isodow from gs)::integer
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'slot_id', s_stats.slot_id,
        'location_code', s_stats.location_code,
        'location_name', s_stats.location_name,
        'class_name', s_stats.class_name,
        'slot_label', s_stats.slot_label,
        'day_of_week', s_stats.day_of_week,
        'start_time', s_stats.start_time,
        'enrolled_count', s_stats.enrolled_count,
        'scheduled_classes_count', s_stats.scheduled_classes_count,
        'sessions_held_count', s_stats.sessions_held_count,
        'sessions_cancelled_count', s_stats.sessions_cancelled_count,
        'present_count', s_stats.present_count,
        'absent_count', s_stats.absent_count,
        'excused_count', s_stats.excused_count,
        'attendance_rate', case
          when (s_stats.present_count + s_stats.absent_count) > 0
            then round((s_stats.present_count::numeric / (s_stats.present_count + s_stats.absent_count)::numeric) * 100, 1)
          else null
        end
      )
      order by s_stats.location_name asc, s_stats.day_of_week asc, s_stats.start_time asc
    ),
    '[]'::jsonb
  )
  into v_slots
  from (
    select
      cs.id as slot_id,
      l.code as location_code,
      l.name as location_name,
      c.name as class_name,
      cs.label as slot_label,
      cs.day_of_week,
      cs.start_time,
      coalesce(enr.enrolled_count, 0) as enrolled_count,
      coalesce(md.day_count, 0) as scheduled_classes_count,
      coalesce(ses.sessions_held_count, 0) as sessions_held_count,
      coalesce(ses.sessions_cancelled_count, 0) as sessions_cancelled_count,
      coalesce(att.present_count, 0) as present_count,
      coalesce(att.absent_count, 0) as absent_count,
      coalesce(att.excused_count, 0) as excused_count
    from public.class_slots cs
    join public.classes c on c.id = cs.class_id and c.active = true
    join public.locations l on l.id = c.location_id and l.active = true
    left join month_days md on md.iso_dow = cs.day_of_week
    left join (
      select class_id, count(*)::integer as enrolled_count
      from public.class_students cst
      join public.students s on s.id = cst.student_id and s.deleted_at is null and s.active = true
      where cst.active = true
      group by class_id
    ) enr on enr.class_id = c.id
    left join (
      select
        slot_id,
        count(*) filter (where status <> 'cancelled')::integer as sessions_held_count,
        count(*) filter (where status = 'cancelled')::integer as sessions_cancelled_count
      from public.attendance_sessions
      where session_date between v_month and v_month_end
        and slot_id is not null
      group by slot_id
    ) ses on ses.slot_id = cs.id
    left join (
      select
        ases.slot_id,
        count(*) filter (where ar.status = 'present')::integer as present_count,
        count(*) filter (where ar.status = 'absent')::integer as absent_count,
        count(*) filter (where ar.status = 'excused')::integer as excused_count
      from public.attendance_records ar
      join public.attendance_sessions ases on ases.id = ar.session_id
      where ases.session_date between v_month and v_month_end
        and ases.status <> 'cancelled'
        and ases.slot_id is not null
      group by ases.slot_id
    ) att on att.slot_id = cs.id
    where cs.active = true
  ) s_stats;

  return jsonb_build_object(
    'month', v_month,
    'prev_fee_month', v_prev_month,
    'attendance_rate', v_att_rate,
    'present_count', v_present,
    'absent_count', v_absent,
    'excused_count', v_excused,
    'fees_overdue_count', v_fees_overdue,
    'weekly_slots_count', v_weekly_slots,
    'scheduled_classes_count', v_scheduled_classes,
    'sessions_held_count', v_sessions_held,
    'sessions_cancelled_count', v_sessions_cancelled,
    'location_breakdown', v_locations,
    'slot_breakdown', v_slots
  );
end;
$$;

revoke all on function public.coach_monthly_stats(date) from public, anon, authenticated;
grant execute on function public.coach_monthly_stats(date) to authenticated;

-- Allow coaches/admins to cancel (or restore) a class session for a date
create or replace function public.set_attendance_session_cancelled(
  p_location_id uuid,
  p_class_id uuid,
  p_slot_id uuid,
  p_session_date date,
  p_cancelled boolean,
  p_reason text default null,
  p_device_uuid uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_role text;
  v_coach_id uuid;
  v_device_id uuid;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_class_active boolean;
  v_starts_at timestamptz;
  v_start_time time;
  v_session public.attendance_sessions%rowtype;
  v_clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not private.is_staff() then
    raise exception 'Forbidden: active staff access required.' using errcode = '42501';
  end if;

  v_profile_id := private.current_profile_id();
  select sp.role into v_role from public.staff_profiles sp where sp.id = v_profile_id;

  if p_location_id is null or p_class_id is null or p_session_date is null then
    raise exception 'location_id, class_id, and session_date are required.' using errcode = '22023';
  end if;

  if p_session_date > v_today_ist then
    raise exception 'Attendance cannot be marked or cancelled for future dates.' using errcode = '22023';
  end if;

  if v_role <> 'admin' and (v_today_ist - p_session_date) > 2 then
    raise exception 'Coaches can only cancel or edit sessions within 2 days of the class date.' using errcode = '42501';
  end if;

  select c.active into v_class_active
  from public.classes c
  where c.id = p_class_id and c.location_id = p_location_id;

  if not found then
    raise exception 'Class not found at the selected location.' using errcode = 'P0002';
  end if;

  if v_role <> 'admin' and not v_class_active then
    raise exception 'This class is inactive and cannot be modified by coaches.' using errcode = '42501';
  end if;

  if p_device_uuid is not null then
    select d.id into v_device_id
    from public.devices d
    where d.device_uuid = p_device_uuid and d.profile_id = v_profile_id
    limit 1;
  end if;

  select id into v_coach_id from public.coaches where profile_id = v_profile_id and active = true limit 1;

  -- Check non-cancelled session first, then most recent cancelled session
  select * into v_session
  from public.attendance_sessions
  where class_id = p_class_id
    and session_date = p_session_date
    and ((p_slot_id is null and slot_id is null) or slot_id = p_slot_id)
  order by case when status <> 'cancelled' then 0 else 1 end, updated_at desc
  limit 1
  for update;

  if p_cancelled then
    if found then
      update public.attendance_sessions
      set status = 'cancelled',
          notes = coalesce(v_clean_reason, 'Class cancelled / suspended'),
          updated_at = now()
      where id = v_session.id
      returning * into v_session;
    else
      if p_slot_id is not null then
        select start_time into v_start_time from public.class_slots where id = p_slot_id;
      end if;
      v_starts_at := ((p_session_date::text || ' ' || coalesce(v_start_time::text, '06:00:00'))::timestamp at time zone 'Asia/Kolkata');

      insert into public.attendance_sessions (
        location_id,
        class_id,
        slot_id,
        session_date,
        starts_at,
        coach_id,
        opened_by,
        device_id,
        status,
        notes
      ) values (
        p_location_id,
        p_class_id,
        p_slot_id,
        p_session_date,
        v_starts_at,
        v_coach_id,
        v_profile_id,
        v_device_id,
        'cancelled',
        coalesce(v_clean_reason, 'Class cancelled / suspended')
      )
      returning * into v_session;
    end if;

    insert into public.audit_logs (
      actor_profile_id, device_id, entity_type, entity_id, action, reason, after_data
    ) values (
      v_profile_id, v_device_id, 'attendance_session', v_session.id, 'session_cancelled',
      coalesce(v_clean_reason, 'Class cancelled / suspended'),
      jsonb_build_object('class_id', p_class_id, 'slot_id', p_slot_id, 'session_date', p_session_date, 'status', 'cancelled')
    );

    return to_jsonb(v_session);
  else
    if found and v_session.status = 'cancelled' then
      -- Re-open only if no active session already exists for that slot/date
      if exists (
        select 1 from public.attendance_sessions
        where class_id = p_class_id
          and session_date = p_session_date
          and ((p_slot_id is null and slot_id is null) or slot_id = p_slot_id)
          and status <> 'cancelled'
          and id <> v_session.id
      ) then
        delete from public.attendance_sessions where id = v_session.id;
      else
        update public.attendance_sessions
        set status = 'open',
            notes = v_clean_reason,
            updated_at = now()
        where id = v_session.id
        returning * into v_session;
      end if;

      insert into public.audit_logs (
        actor_profile_id, device_id, entity_type, entity_id, action, reason, after_data
      ) values (
        v_profile_id, v_device_id, 'attendance_session', v_session.id, 'session_reopened',
        coalesce(v_clean_reason, 'Class cancellation reverted'),
        jsonb_build_object('class_id', p_class_id, 'slot_id', p_slot_id, 'session_date', p_session_date, 'status', 'open')
      );
    end if;

    return coalesce(to_jsonb(v_session), jsonb_build_object('status', 'open'));
  end if;
end;
$$;

revoke all on function public.set_attendance_session_cancelled(uuid, uuid, uuid, date, boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.set_attendance_session_cancelled(uuid, uuid, uuid, date, boolean, text, uuid) to authenticated;
