-- Fix ambiguous column reference `expires_at` in private.issue_student_portal_session
create or replace function private.issue_student_portal_session(p_student_id uuid)
returns table (session_token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires_at timestamptz := now() + interval '7 days';
begin
  delete from public.student_portal_sessions sps
  where sps.student_id = p_student_id
    and (sps.expires_at < now() - interval '1 day' or sps.revoked_at < now() - interval '1 day');

  insert into public.student_portal_sessions (student_id, token_hash, expires_at)
  values (p_student_id, private.hash_portal_token(v_token), v_expires_at);

  session_token := v_token;
  expires_at := v_expires_at;
  return next;
end;
$$;

revoke all on function private.issue_student_portal_session(uuid) from public, anon, authenticated;
