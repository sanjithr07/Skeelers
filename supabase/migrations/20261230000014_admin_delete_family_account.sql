-- ============================================================================
-- Migration: 000018 - Admin Family Account Deletion
-- 1. Adds admin-only DELETE policy on public.family_accounts.
-- 2. Adds public.admin_delete_family_account(...) RPC so admins can cleanly
--    remove registered portal accounts (including their auth.users login when
--    the user is not also a staff member) and either unlink linked students
--    as walk-in profiles or remove/archive them safely.
-- ============================================================================

grant delete on public.family_accounts to authenticated;

drop policy if exists family_accounts_delete_admin on public.family_accounts;
create policy family_accounts_delete_admin
  on public.family_accounts for delete
  to authenticated
  using ((select private.is_admin()));

create or replace function public.admin_delete_family_account(
  p_family_account_id uuid,
  p_remove_students boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_profile_id uuid := private.current_profile_id();
  v_fa public.family_accounts%rowtype;
  v_st record;
  v_student_codes text[] := array[]::text[];
  v_has_history boolean;
  v_is_staff boolean := false;
  v_auth_deleted boolean := false;
  v_unlinked_count integer := 0;
  v_deleted_count integer := 0;
  v_archived_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: administrator access required.' using errcode = '42501';
  end if;

  if p_family_account_id is null then
    raise exception 'Account ID is required.' using errcode = '22023';
  end if;

  select * into v_fa
  from public.family_accounts
  where id = p_family_account_id
  for update;

  if not found then
    raise exception 'Registered account not found.' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(s.student_code order by s.student_code), array[]::text[])
  into v_student_codes
  from public.students s
  where s.family_account_id = v_fa.id
    and s.deleted_at is null;

  if coalesce(p_remove_students, false) then
    for v_st in
      select s.id, s.student_code
      from public.students s
      where s.family_account_id = v_fa.id
        and s.deleted_at is null
    loop
      select (
        exists (select 1 from public.attendance_records ar where ar.student_id = v_st.id)
        or exists (select 1 from public.student_monthly_fees smf where smf.student_id = v_st.id)
      ) into v_has_history;

      if v_has_history then
        update public.students
        set active = false,
            deleted_at = now(),
            family_account_id = null,
            relationship = 'child'
        where id = v_st.id;
        v_archived_count := v_archived_count + 1;
      else
        delete from public.students
        where id = v_st.id;
        v_deleted_count := v_deleted_count + 1;
      end if;
    end loop;
  else
    update public.students
    set family_account_id = null,
        relationship = 'child'
    where family_account_id = v_fa.id
      and deleted_at is null;
    get diagnostics v_unlinked_count = row_count;
  end if;

  select exists (
    select 1
    from public.staff_profiles sp
    where sp.auth_user_id = v_fa.auth_user_id
  ) into v_is_staff;

  delete from public.family_accounts
  where id = v_fa.id;

  if not v_is_staff and v_fa.auth_user_id is not null then
    delete from auth.users
    where id = v_fa.auth_user_id;
    v_auth_deleted := true;
  end if;

  insert into public.audit_logs (
    actor_profile_id, entity_type, entity_id, action, before_data, after_data
  ) values (
    v_admin_profile_id,
    'family_account',
    v_fa.id,
    'admin_deleted_family_account',
    jsonb_build_object(
      'email', v_fa.email,
      'holder_date_of_birth', v_fa.holder_date_of_birth,
      'linked_student_codes', v_student_codes
    ),
    jsonb_build_object(
      'remove_students', coalesce(p_remove_students, false),
      'auth_user_deleted', v_auth_deleted,
      'staff_user_preserved', v_is_staff,
      'unlinked_students', v_unlinked_count,
      'deleted_students', v_deleted_count,
      'archived_students', v_archived_count
    )
  );

  return jsonb_build_object(
    'id', v_fa.id,
    'email', v_fa.email,
    'auth_user_deleted', v_auth_deleted,
    'staff_user_preserved', v_is_staff,
    'unlinked_students', v_unlinked_count,
    'deleted_students', v_deleted_count,
    'archived_students', v_archived_count
  );
end;
$$;

revoke all on function public.admin_delete_family_account(uuid, boolean) from public, anon;
grant execute on function public.admin_delete_family_account(uuid, boolean) to authenticated;
