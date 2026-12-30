-- ============================================================================
-- SAMS Schema, RLS, Age-Based Self/Child Rules, and Sync Verification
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
  v_adult_auth_id uuid := gen_random_uuid();
  v_minor_auth_id uuid := gen_random_uuid();
  v_admin_profile_id uuid;
  v_coach_profile_id uuid;
  v_adult_family_id uuid;
  v_device_uuid uuid := gen_random_uuid();
  v_res jsonb;
  v_self_id uuid;
  v_john_id uuid;
  v_jane_id uuid;
  v_minor_stu_id uuid;
  v_walkin_id uuid;
  v_rec_id uuid;
  v_op1 uuid := gen_random_uuid();
  v_op2 uuid := gen_random_uuid();
  v_op3 uuid := gen_random_uuid();
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_perm_denied boolean := false;
  v_student_seq_val bigint;
  v_student_seq_called boolean;
  v_coach_seq_val bigint;
  v_coach_seq_called boolean;
  v_admin_seq_val bigint;
  v_admin_seq_called boolean;
  v_count integer;
begin
  select last_value, is_called into v_student_seq_val, v_student_seq_called from public.student_code_seq;
  select last_value, is_called into v_coach_seq_val, v_coach_seq_called from public.coach_code_seq;
  select last_value, is_called into v_admin_seq_val, v_admin_seq_called from public.admin_code_seq;

  select id into v_decathlon_id from public.locations where code = 'DEC-THL';
  assert v_decathlon_id is not null, 'Decathlon location must exist';

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_admin_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-test@skeelers.in', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_coach_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'coach-test@skeelers.in', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_adult_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parent.doe@example.com', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"holder_dob":"1990-05-10"}'::jsonb, now(), now()),
    (v_minor_auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'minor.skater@example.com', crypt('TestPass123!', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"holder_dob":"2013-06-15"}'::jsonb, now(), now());

  insert into public.staff_profiles (auth_user_id, role, full_name, email)
  values (v_admin_auth_id, 'admin', 'Test Admin', 'admin-test@skeelers.in')
  returning id into v_admin_profile_id;

  insert into public.admin_users (profile_id, admin_code) values (v_admin_profile_id, 'ADM-TEST99');

  insert into public.staff_profiles (auth_user_id, role, full_name, email)
  values (v_coach_auth_id, 'coach', 'Coach A', 'coach-test@skeelers.in')
  returning id into v_coach_profile_id;

  insert into public.coaches (profile_id, coach_code, full_name, email) values (v_coach_profile_id, 'CCH-TEST99', 'Coach A', 'coach-test@skeelers.in');

  -- Anon checks
  perform set_config('role', 'anon', true);

  v_perm_denied := false;
  begin
    execute 'select count(*) from public.students';
    assert false, 'anon must not be able to SELECT public.students';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege for anon on students';

  v_perm_denied := false;
  begin
    execute 'select public.family_portal_dashboard()';
    assert false, 'anon must not execute family_portal_dashboard';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege for anon on family_portal_dashboard';

  -- ADULT (18+) Account checks: Register Myself + Register Multiple Children
  perform set_config('role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', v_adult_auth_id,
      'role', 'authenticated',
      'email', 'parent.doe@example.com',
      'user_metadata', json_build_object('holder_dob', '1990-05-10')
    )::text,
    true
  );

  -- Dashboard auto-bootstraps account & exposes adult flags
  v_res := public.family_portal_dashboard();
  assert (v_res->'account'->>'is_adult')::boolean = true, 'Adult account must have is_adult=true';
  assert (v_res->'account'->>'can_register_self')::boolean = true, 'Adult can register self initially';
  assert (v_res->'account'->>'can_register_child')::boolean = true, 'Adult can register child';

  -- Register self (adult)
  v_res := public.family_register_student(
    'Parent Doe', date '1995-01-01', 'Kottayam, Kerala',
    '9876543210', null, null, null,
    'O+', 'Working', null, null, null, 'self'
  );
  assert v_res->>'status' = 'created', 'Adult self registration must succeed';
  assert (v_res->'student'->>'relationship') = 'self', 'Self relationship must save';
  assert (v_res->'student'->>'date_of_birth') = '1990-05-10', 'Self DOB must lock to holder_date_of_birth';
  v_self_id := (v_res->'student'->>'id')::uuid;

  -- Cannot register a 2nd self profile
  v_perm_denied := false;
  begin
    perform public.family_register_student(
      'Second Self', date '1990-05-10', 'Kottayam, Kerala',
      '9876543299', null, null, null,
      null, 'Working', null, null, null, 'self'
    );
    assert false, 'Must not allow 2nd self profile';
  exception when invalid_parameter_value then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected rejection on duplicate self profile';

  -- Register Child 1 (John - School) and Child 2 (Jane - College)
  v_res := public.family_register_student(
    'John Doe', date '2014-05-10', 'Kottayam, Kerala',
    null, 'Parent Doe', '+91 98765 43210', 'parent.doe@example.com',
    'O+', 'School', 'CMS College School', 'cbse', null, 'child'
  );
  assert v_res->>'status' = 'created', 'John should register';
  assert (v_res->'student'->>'school_board') = 'CBSE', 'Board must normalize to CBSE';
  v_john_id := (v_res->'student'->>'id')::uuid;

  v_res := public.family_register_student(
    'Jane Doe', date '2007-08-20', 'Kottayam, Kerala',
    '9876543211', null, '+91 98765 43210', 'parent.doe@example.com',
    'A+', 'College', null, null, 'CMS College Kottayam', 'child'
  );
  assert v_res->>'status' = 'created', '2nd child Jane must be allowed';
  v_jane_id := (v_res->'student'->>'id')::uuid;

  -- Duplicate check on child
  v_res := public.family_register_student(
    '  john   doe ', date '2014-05-10', 'Kottayam, Kerala',
    null, 'Parent Doe', '9876543210', 'parent.doe@example.com',
    'O+', 'School', 'CMS College School', 'cbse', null, 'child'
  );
  assert v_res->>'status' = 'duplicate', 'Duplicate child registration must be blocked';

  -- Update child details & child DOB works
  v_res := public.family_update_student(
    v_john_id,
    'John Doe', date '2014-05-11', 'Updated Kottayam Address',
    null, 'Parent Doe', '9876543210', 'parent.doe@example.com',
    'O+', 'School', 'CMS High School', 'ICSE', null
  );
  assert v_res->>'status' = 'updated', 'Parent update on child must succeed';
  assert (v_res->'student'->>'date_of_birth') = '2014-05-11', 'Child DOB edit must succeed';

  -- Security test: Adult cannot tamper with fee_status or student_code or holder_date_of_birth
  v_perm_denied := false;
  begin
    update public.students set fee_status = 'paid' where id = v_john_id;
    assert false, 'Parent must not modify fee_status';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected guard rejection when parent modifies fee_status';

  v_perm_denied := false;
  begin
    update public.family_accounts set holder_date_of_birth = date '2000-01-01' where auth_user_id = v_adult_auth_id;
    assert false, 'User must not change locked holder_date_of_birth';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected guard rejection when modifying holder_date_of_birth';

  v_res := public.family_portal_dashboard();
  assert jsonb_array_length(v_res->'children') = 3, 'Dashboard must return self + 2 children';
  assert (v_res->'account'->>'can_register_self')::boolean = false, 'can_register_self must be false once registered';

  select id into v_adult_family_id from public.family_accounts where auth_user_id = v_adult_auth_id;

  -- MINOR (< 18) Account checks: Own profile only, DOB locked, max 1 profile, isolated from Adult account
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', v_minor_auth_id,
      'role', 'authenticated',
      'email', 'minor.skater@example.com',
      'user_metadata', json_build_object('holder_dob', '2013-06-15')
    )::text,
    true
  );

  select count(*) into v_count from public.students;
  assert v_count = 0, 'Minor account must see zero students from other accounts';

  v_res := public.family_portal_dashboard();
  assert (v_res->'account'->>'is_adult')::boolean = false, 'Minor account must have is_adult=false';
  assert (v_res->'account'->>'can_register_self')::boolean = true, 'Minor can register own profile initially';
  assert (v_res->'account'->>'can_register_child')::boolean = false, 'Minor cannot register children';

  -- Even if minor passes 'child' & another DOB, server forces 'self' and '2013-06-15'
  v_res := public.family_register_student(
    'Minor Skater', date '2010-01-01', 'Kottayam, Kerala',
    '9998887771', 'Guardian One', '9998887772', 'minor.skater@example.com',
    'B+', 'School', 'St. Marys', 'CBSE', null, 'child'
  );
  assert v_res->>'status' = 'created', 'Minor own profile must register';
  assert (v_res->'student'->>'relationship') = 'self', 'Minor profile must be forced to self';
  assert (v_res->'student'->>'date_of_birth') = '2013-06-15', 'Minor DOB must be locked to holder_dob';
  v_minor_stu_id := (v_res->'student'->>'id')::uuid;

  -- Minor cannot add a 2nd student
  v_perm_denied := false;
  begin
    perform public.family_register_student(
      'Minor Sibling', date '2016-01-01', 'Kottayam, Kerala',
      null, 'Guardian One', '9998887772', 'minor.skater@example.com',
      'B+', 'School', 'St. Marys', 'CBSE', null, 'child'
    );
    assert false, 'Minor must not register a 2nd student';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege when minor adds a 2nd profile';

  -- Minor cannot change own DOB via direct UPDATE
  v_perm_denied := false;
  begin
    update public.students set date_of_birth = date '2000-01-01' where id = v_minor_stu_id;
    assert false, 'Minor must not edit locked DOB';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege when minor updates DOB';

  -- Minor cannot attach student to Adult account
  v_perm_denied := false;
  begin
    insert into public.students (family_account_id, full_name, date_of_birth, phone, address)
    values (v_adult_family_id, 'Injected Kid', date '2015-01-01', '9999999999', 'Kottayam');
    assert false, 'Minor must not attach student to another account';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected insufficient_privilege on cross-account insert';

  -- Admin checks
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_auth_id, 'role', 'authenticated', 'email', 'admin-test@skeelers.in')::text,
    true
  );

  insert into public.classes (location_id, name, created_by)
  values (v_decathlon_id, 'Beginners Batch', v_admin_profile_id)
  returning id into v_class_id;

  insert into public.class_slots (class_id, day_of_week, start_time, end_time, label)
  values (v_class_id, 3, time '16:00', time '17:00', 'Wednesday 4:00 PM')
  returning id into v_slot_id;

  insert into public.students (full_name, date_of_birth, guardian_name, guardian_phone, address, occupation_status)
  values ('Walkin Student', date '2016-03-15', 'Walkin Parent', '9123456789', 'Kottayam', 'Other')
  returning id into v_walkin_id;
  assert v_walkin_id is not null, 'Admin direct student INSERT via RLS must generate SKL code cleanly';

  -- Coach checks
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_coach_auth_id, 'role', 'authenticated', 'email', 'coach-test@skeelers.in')::text,
    true
  );

  v_perm_denied := false;
  begin
    insert into public.locations (code, name) values ('BAD', 'Unauthorized Place');
    assert false, 'Coach must not insert locations';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected RLS denial when coach creates location';

  v_res := public.register_device(v_device_uuid, 'Coach Pixel', '1.0.0');
  assert v_res->>'status' = 'active', 'Device must register as active';

  v_res := public.upsert_class_student(v_class_id, v_john_id, true, v_device_uuid);
  assert (v_res->>'active')::boolean = true, 'John must be enrolled in class';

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
        'session_date', (v_today_ist - 3),
        'student_id', v_john_id,
        'status', 'present',
        'marked_at', now()
      )
    )
  );
  assert (v_res->'results'->0->>'result_status') = 'applied', 'First op must apply';
  assert (v_res->'results'->1->>'error_code') = 'CORRECTION_WINDOW_EXPIRED', '3-day-old edit by coach must reject';
  v_rec_id := (v_res->'results'->0->>'record_id')::uuid;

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

  -- Admin correction + device revocation
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_auth_id, 'role', 'authenticated', 'email', 'admin-test@skeelers.in')::text,
    true
  );
  v_res := public.admin_correct_attendance(v_rec_id, 'absent', 'Verified against sign-in sheet');
  assert v_res->>'status' = 'absent' and (v_res->>'version')::int = 2, 'Admin correction must bump version';

  update public.devices set active = false where device_uuid = v_device_uuid;
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_coach_auth_id, 'role', 'authenticated', 'email', 'coach-test@skeelers.in')::text,
    true
  );
  v_perm_denied := false;
  begin
    perform public.sync_attendance_batch(v_device_uuid, '[]'::jsonb);
    assert false, 'Revoked device must fail';
  exception when insufficient_privilege then
    v_perm_denied := true;
  end;
  assert v_perm_denied, 'Expected revoked device denial';

  perform set_config('role', 'postgres', true);
  perform setval('public.student_code_seq', v_student_seq_val, v_student_seq_called);
  perform setval('public.coach_code_seq', v_coach_seq_val, v_coach_seq_called);
  perform setval('public.admin_code_seq', v_admin_seq_val, v_admin_seq_called);
end $$;

select 'ALL_SAMS_SCHEMA_TESTS_PASSED' as test_status;

rollback;
