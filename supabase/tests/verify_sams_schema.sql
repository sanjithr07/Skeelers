-- ============================================================================
-- SAMS Schema, RLS, Sibling Deduplication, and Offline Sync Verification
-- Runs inside a rolled-back transaction so no test records persist.
-- ============================================================================
begin;

do $$
declare
  v_decathlon_id uuid;
  v_class_id uuid;
  v_slot_id uuid;
  v_admin_auth_id uuid := gen_random_uuid();
  v_coach_auth_id uuid := gen_random_uuid();
  v_admin_profile_id uuid;
  v_coach_profile_id uuid;
  v_device_uuid uuid := gen_random_uuid();
  v_res jsonb;
  v_john_id uuid;
  v_jane_id uuid;
  v_rec_id uuid;
  v_op1 uuid := gen_random_uuid();
  v_op2 uuid := gen_random_uuid();
  v_op3 uuid := gen_random_uuid();
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_perm_denied boolean := false;
  v_student_seq_val bigint;
  v_student_seq_called boolean;
begin
  select last_value, is_called into v_student_seq_val, v_student_seq_called from public.student_code_seq;
  -- 0. Verify seeded locations
  select id into v_decathlon_id from public.locations where code = 'DEC-THL';
  assert v_decathlon_id is not null, 'Decathlon location must exist';

  -- 1. Provision test auth users, admin_users, coaches (superuser setup inside tx)
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_admin_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-test@skeelers.in', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_coach_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'coach-test@skeelers.in', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.staff_profiles (auth_user_id, role, full_name, email)
  values (v_admin_auth_id, 'admin', 'Test Admin', 'admin-test@skeelers.in')
  returning id into v_admin_profile_id;

  insert into public.admin_users (profile_id) values (v_admin_profile_id);

  insert into public.staff_profiles (auth_user_id, role, full_name, email)
  values (v_coach_auth_id, 'coach', 'Coach A', 'coach-test@skeelers.in')
  returning id into v_coach_profile_id;

  insert into public.coaches (profile_id, full_name, email) values (v_coach_profile_id, 'Coach A', 'coach-test@skeelers.in');

  -- 2. Test ANON public portal permissions & sibling registration
  perform set_config('role', 'anon', true);

  -- Anon cannot SELECT public.students directly
  begin
    execute 'select count(*) from public.students';
    assert false, 'anon must not be able to SELECT public.students';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege for anon on students';

  -- Register sibling 1 (John - School)
  v_res := public.register_student(
    'John Doe', date '2014-05-10', 'Kottayam, Kerala',
    null, 'Parent Doe', '+91 98765 43210', 'parent.doe@example.com',
    'O+', 'School', 'CMS College School', 'cbse', null
  );
  assert v_res->>'status' = 'created', 'John should register';
  v_john_id := (v_res->'student'->>'id')::uuid;

  -- Register sibling 2 (Jane - College) with SAME parent phone & email
  v_res := public.register_student(
    'Jane Doe', date '2007-08-20', 'Kottayam, Kerala',
    '9876543211', null, '+91 98765 43210', 'parent.doe@example.com',
    'A+', 'College', null, null, 'CMS College Kottayam'
  );
  assert v_res->>'status' = 'created', 'Sibling Jane with same parent phone/email must be allowed';
  assert (v_res->'student'->>'college_name') = 'CMS College Kottayam', 'College name must be saved';
  v_jane_id := (v_res->'student'->>'id')::uuid;

  -- Duplicate registration of John must be caught
  v_res := public.register_student(
    '  john   doe ', date '2014-05-10', 'Kottayam, Kerala',
    null, 'Parent Doe', '9876543210', 'parent.doe@example.com'
  );
  assert v_res->>'status' = 'duplicate', 'Duplicate registration must be blocked';

  -- Name + DOB portal lookup
  v_res := public.student_portal_lookup('john doe', date '2014-05-10');
  assert v_res->>'status' = 'found', 'Portal lookup must find John';
  assert (v_res->'student'->>'school_board') = 'CBSE', 'Board must normalize to CBSE';

  -- 3. Test ADMIN creates class and slot
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_auth_id, 'role', 'authenticated')::text, true);

  insert into public.classes (location_id, name, created_by)
  values (v_decathlon_id, 'Beginners Batch', v_admin_profile_id)
  returning id into v_class_id;

  insert into public.class_slots (class_id, day_of_week, start_time, end_time, label)
  values (v_class_id, 3, time '16:00', time '17:00', 'Wednesday 4:00 PM')
  returning id into v_slot_id;

  -- 4. Test COACH A workflow
  perform set_config('request.jwt.claims', json_build_object('sub', v_coach_auth_id, 'role', 'authenticated')::text, true);

  -- Coach cannot insert into locations
  v_perm_denied := false;
  begin
    insert into public.locations (code, name) values ('BAD', 'Unauthorized Place');
    assert false, 'Coach must not insert locations';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected RLS denial when coach creates location';

  -- Coach registers device
  v_res := public.register_device(v_device_uuid, 'Coach Pixel', '1.0.0');
  assert v_res->>'status' = 'active', 'Device must register as active';

  -- Coach adds John to Beginners Batch (covers all slots of that class)
  v_res := public.upsert_class_student(v_class_id, v_john_id, true, v_device_uuid);
  assert (v_res->>'active')::boolean = true, 'John must be enrolled in class';

  -- Coach marks attendance offline + syncs batch (with idempotency retry + yesterday rejection)
  v_res := public.sync_attendance_batch(
    v_device_uuid,
    jsonb_build_array(
      jsonb_build_object(
        'operation_id', v_op1,
        'location_id', v_decathlon_id,
        'class_id', v_class_id,
        'slot_id', v_slot_id,
        'session_date', v_today_ist,
        'student_id', v_john_id,
        'status', 'present',
        'marked_at', now()
      ),
      jsonb_build_object(
        'operation_id', v_op2,
        'location_id', v_decathlon_id,
        'class_id', v_class_id,
        'slot_id', v_slot_id,
        'session_date', (v_today_ist - 1),
        'student_id', v_john_id,
        'status', 'present',
        'marked_at', now()
      )
    )
  );
  assert (v_res->'results'->0->>'result_status') = 'applied', 'First op must apply';
  assert (v_res->'results'->1->>'error_code') = 'CORRECTION_WINDOW_EXPIRED', 'Yesterday edit by coach must reject';
  v_rec_id := (v_res->'results'->0->>'record_id')::uuid;

  -- Retry same operation_id (idempotent) + stale expected_version conflict
  v_res := public.sync_attendance_batch(
    v_device_uuid,
    jsonb_build_array(
      jsonb_build_object(
        'operation_id', v_op1,
        'location_id', v_decathlon_id,
        'class_id', v_class_id,
        'slot_id', v_slot_id,
        'session_date', v_today_ist,
        'student_id', v_john_id,
        'status', 'present',
        'marked_at', now()
      ),
      jsonb_build_object(
        'operation_id', v_op3,
        'location_id', v_decathlon_id,
        'class_id', v_class_id,
        'slot_id', v_slot_id,
        'session_date', v_today_ist,
        'student_id', v_john_id,
        'status', 'absent',
        'expected_version', 99,
        'marked_at', now()
      )
    )
  );
  assert (v_res->'results'->0->>'result_status') = 'duplicate', 'Retry must return duplicate';
  assert (v_res->'results'->1->>'result_status') = 'conflict', 'Version mismatch must return conflict';

  -- 5. Test ADMIN correction + device revocation
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_auth_id, 'role', 'authenticated')::text, true);
  v_res := public.admin_correct_attendance(v_rec_id, 'absent', 'Verified against sign-in sheet');
  assert v_res->>'status' = 'absent' and (v_res->>'version')::int = 2, 'Admin correction must bump version';

  -- Revoke device and confirm coach sync is blocked
  update public.devices set active = false where device_uuid = v_device_uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_coach_auth_id, 'role', 'authenticated')::text, true);
  v_perm_denied := false;
  begin
    perform public.sync_attendance_batch(v_device_uuid, '[]'::jsonb);
    assert false, 'Revoked device must fail';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected revoked device denial';

  -- Reset role to owner before restoring non-transactional sequences
  perform set_config('role', 'postgres', true);
  perform setval('public.student_code_seq', v_student_seq_val, v_student_seq_called);
  perform setval('public.coach_code_seq', 1, false);
  perform setval('public.admin_code_seq', 1, false);
end $$;

select 'ALL_SAMS_SCHEMA_TESTS_PASSED' as test_status;

rollback;
