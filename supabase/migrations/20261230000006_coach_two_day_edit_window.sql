-- ============================================================================
-- Migration: 000011 - Coach 2-Day Attendance Edit Window & No Future Marking
-- Allows coaches to mark/edit attendance for today and the previous 2 IST days
-- (e.g. on Wednesday, Monday is editable while Sunday is view-only), and blocks
-- future session dates from being marked in advance.
-- ============================================================================

drop policy if exists attendance_sessions_insert_staff on public.attendance_sessions;
create policy attendance_sessions_insert_staff
  on public.attendance_sessions for insert
  to authenticated
  with check (
    (select private.is_admin())
    or (
      (select private.is_staff())
      and session_date between ((now() at time zone 'Asia/Kolkata')::date - 2)
                           and (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists attendance_sessions_update_staff on public.attendance_sessions;
create policy attendance_sessions_update_staff
  on public.attendance_sessions for update
  to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_staff())
      and status <> 'cancelled'
      and session_date between ((now() at time zone 'Asia/Kolkata')::date - 2)
                           and (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    (select private.is_admin())
    or (
      (select private.is_staff())
      and status in ('open', 'completed')
      and session_date between ((now() at time zone 'Asia/Kolkata')::date - 2)
                           and (now() at time zone 'Asia/Kolkata')::date
    )
  );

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
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_existing_op public.processed_operations%rowtype;
  v_session public.attendance_sessions%rowtype;
  v_existing_rec public.attendance_records%rowtype;
  v_new_rec public.attendance_records%rowtype;
  v_coach_id uuid;
  v_class_active boolean;
  v_resp jsonb;
begin
  if v_op_id is null or v_student_id is null or v_status not in ('present', 'absent', 'excused', 'unmarked') then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'INVALID_PAYLOAD',
      'message', 'operation_id, student_id, and valid status are required.'
    );
  end if;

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

  -- If unmarking and no session exists yet, reject expired/future window if supplied, else clean no-op
  if v_session.id is null and v_status = 'unmarked' then
    if v_session_date is not null and (v_session_date > v_today_ist or v_session_date > v_marked_date_ist) then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'FUTURE_DATE_NOT_ALLOWED',
        'message', 'Attendance cannot be marked for future dates.'
      );
    end if;

    if p_role <> 'admin' and v_session_date is not null and (v_marked_date_ist - v_session_date) > 2 then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'CORRECTION_WINDOW_EXPIRED',
        'message', 'Coaches can only mark or edit attendance for up to 2 days after the class date.'
      );
    end if;

    v_resp := jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'applied',
      'status', null,
      'version', null
    );
    insert into public.processed_operations (
      operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload
    ) values (
      v_op_id, p_profile_id, p_device_id, 'attendance_record', null, 'applied', v_resp
    );
    return v_resp;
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

    if v_session_date > v_today_ist or v_session_date > v_marked_date_ist then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'FUTURE_DATE_NOT_ALLOWED',
        'message', 'Attendance cannot be marked for future dates.'
      );
    end if;

    if p_role <> 'admin' and (v_marked_date_ist - v_session_date) > 2 then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'CORRECTION_WINDOW_EXPIRED',
        'message', 'Coaches can only mark or edit attendance for up to 2 days after the class date.'
      );
    end if;

    select c.active into v_class_active
    from public.classes c
    where c.id = v_class_id;

    if not found or not v_class_active then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'CLASS_INACTIVE',
        'message', 'This class is inactive and cannot record new attendance.'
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
  else
    select c.active into v_class_active
    from public.classes c
    where c.id = v_session.class_id;

    if p_role <> 'admin' and (v_class_active is null or not v_class_active) then
      return jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'rejected',
        'error_code', 'CLASS_INACTIVE',
        'message', 'This class is inactive and cannot be modified by coaches.'
      );
    end if;
  end if;

  if v_session.status = 'cancelled' then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'SESSION_CANCELLED',
      'message', 'Cannot mark attendance for a cancelled session.'
    );
  end if;

  if v_session.session_date > v_today_ist or v_session.session_date > v_marked_date_ist then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'FUTURE_DATE_NOT_ALLOWED',
      'message', 'Attendance cannot be marked for future dates.'
    );
  end if;

  if p_role <> 'admin' and (v_marked_date_ist - v_session.session_date) > 2 then
    return jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'rejected',
      'error_code', 'CORRECTION_WINDOW_EXPIRED',
      'message', 'Coaches can only mark or edit attendance for up to 2 days after the class date.'
    );
  end if;

  select * into v_existing_rec
  from public.attendance_records
  where session_id = v_session.id and student_id = v_student_id
  for update;

  if v_status = 'unmarked' then
    if not found then
      v_resp := jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'applied',
        'session_id', v_session.id,
        'status', null,
        'version', null
      );
      insert into public.processed_operations (
        operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload
      ) values (
        v_op_id, p_profile_id, p_device_id, 'attendance_record', null, 'applied', v_resp
      );
      return v_resp;
    end if;

    if v_expected_version is not null and v_expected_version <> v_existing_rec.version then
      v_resp := jsonb_build_object(
        'operation_id', v_op_id,
        'result_status', 'conflict',
        'error_code', 'VERSION_CONFLICT',
        'record_id', v_existing_rec.id,
        'server_version', v_existing_rec.version,
        'server_status', v_existing_rec.status
      );
      insert into public.processed_operations (
        operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload
      ) values (
        v_op_id, p_profile_id, p_device_id, 'attendance_record', v_existing_rec.id, 'conflict', v_resp
      );
      return v_resp;
    end if;

    delete from public.attendance_records where id = v_existing_rec.id;

    insert into public.audit_logs (
      actor_profile_id, device_id, entity_type, entity_id, action, before_data
    ) values (
      p_profile_id, p_device_id, 'attendance_record', v_existing_rec.id, 'attendance_unmarked',
      jsonb_build_object('session_id', v_session.id, 'student_id', v_student_id, 'status', v_existing_rec.status, 'version', v_existing_rec.version)
    );

    v_resp := jsonb_build_object(
      'operation_id', v_op_id,
      'result_status', 'applied',
      'session_id', v_session.id,
      'record_id', v_existing_rec.id,
      'status', null,
      'version', null
    );

    insert into public.processed_operations (
      operation_id, actor_profile_id, device_id, entity_type, entity_id, result_status, response_payload
    ) values (
      v_op_id, p_profile_id, p_device_id, 'attendance_record', v_existing_rec.id, 'applied', v_resp
    );

    insert into public.sync_events (device_id, operation_id, entity_type, result)
    values (p_device_id, v_op_id, 'attendance_record', 'unmarked');

    return v_resp;
  end if;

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
