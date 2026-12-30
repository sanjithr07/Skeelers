-- ============================================================================
-- Migration: 000016 - Consolidate Permissive RLS Policies for Authenticated Role
-- Eliminates duplicate permissive RLS evaluation overhead across staff/family
-- read and student write policies while preserving exact authorization logic.
-- ============================================================================

-- locations SELECT (authenticated)
drop policy if exists locations_select_staff on public.locations;
drop policy if exists locations_select_authenticated_active on public.locations;
create policy locations_select_authenticated
  on public.locations for select
  to authenticated
  using (active = true or (select private.is_staff()));

-- classes SELECT (authenticated)
drop policy if exists classes_select_staff on public.classes;
drop policy if exists classes_select_authenticated_active on public.classes;
create policy classes_select_authenticated
  on public.classes for select
  to authenticated
  using (active = true or (select private.is_staff()));

-- class_slots SELECT (authenticated)
drop policy if exists class_slots_select_staff on public.class_slots;
drop policy if exists class_slots_select_authenticated_active on public.class_slots;
create policy class_slots_select_authenticated
  on public.class_slots for select
  to authenticated
  using (active = true or (select private.is_staff()));

-- students SELECT / INSERT / UPDATE (authenticated)
drop policy if exists students_select_staff on public.students;
drop policy if exists students_select_family on public.students;
create policy students_select_authenticated
  on public.students for select
  to authenticated
  using (
    deleted_at is null
    and (
      (select private.is_staff())
      or exists (
        select 1
        from public.family_accounts fa
        where fa.id = students.family_account_id
          and fa.auth_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists students_insert_admin on public.students;
drop policy if exists students_insert_family on public.students;
create policy students_insert_authenticated
  on public.students for insert
  to authenticated
  with check (
    (select private.is_admin())
    or (
      deleted_at is null
      and active = true
      and fee_status = 'pending'
      and last_fee_paid_on is null
      and fee_notes is null
      and exists (
        select 1
        from public.family_accounts fa
        where fa.id = students.family_account_id
          and fa.auth_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists students_update_admin on public.students;
drop policy if exists students_update_family on public.students;
create policy students_update_authenticated
  on public.students for update
  to authenticated
  using (
    (select private.is_admin())
    or (
      deleted_at is null
      and active = true
      and exists (
        select 1
        from public.family_accounts fa
        where fa.id = students.family_account_id
          and fa.auth_user_id = (select auth.uid())
      )
    )
  )
  with check (
    (select private.is_admin())
    or (
      deleted_at is null
      and active = true
      and exists (
        select 1
        from public.family_accounts fa
        where fa.id = students.family_account_id
          and fa.auth_user_id = (select auth.uid())
      )
    )
  );

-- class_students SELECT (authenticated)
drop policy if exists class_students_select_staff on public.class_students;
drop policy if exists class_students_select_family on public.class_students;
create policy class_students_select_authenticated
  on public.class_students for select
  to authenticated
  using (
    (select private.is_staff())
    or (
      active = true
      and exists (
        select 1
        from public.students s
        join public.family_accounts fa on fa.id = s.family_account_id
        where s.id = class_students.student_id
          and s.deleted_at is null
          and fa.auth_user_id = (select auth.uid())
      )
    )
  );

-- attendance_records SELECT (authenticated)
drop policy if exists attendance_records_select_staff on public.attendance_records;
drop policy if exists attendance_records_select_family on public.attendance_records;
create policy attendance_records_select_authenticated
  on public.attendance_records for select
  to authenticated
  using (
    (select private.is_staff())
    or exists (
      select 1
      from public.students s
      join public.family_accounts fa on fa.id = s.family_account_id
      where s.id = attendance_records.student_id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );

-- attendance_sessions SELECT (authenticated)
drop policy if exists attendance_sessions_select_staff on public.attendance_sessions;
drop policy if exists attendance_sessions_select_family on public.attendance_sessions;
create policy attendance_sessions_select_authenticated
  on public.attendance_sessions for select
  to authenticated
  using (
    (select private.is_staff())
    or (
      status <> 'cancelled'
      and exists (
        select 1
        from public.attendance_records ar
        join public.students s on s.id = ar.student_id
        join public.family_accounts fa on fa.id = s.family_account_id
        where ar.session_id = attendance_sessions.id
          and s.deleted_at is null
          and fa.auth_user_id = (select auth.uid())
      )
    )
  );

-- student_monthly_fees SELECT (authenticated)
drop policy if exists student_monthly_fees_admin_select on public.student_monthly_fees;
drop policy if exists student_monthly_fees_select_family on public.student_monthly_fees;
create policy student_monthly_fees_select_authenticated
  on public.student_monthly_fees for select
  to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1
      from public.students s
      join public.family_accounts fa on fa.id = s.family_account_id
      where s.id = student_monthly_fees.student_id
        and s.deleted_at is null
        and fa.auth_user_id = (select auth.uid())
    )
  );
