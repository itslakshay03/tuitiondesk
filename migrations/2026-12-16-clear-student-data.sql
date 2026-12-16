-- Atomically remove the signed-in teacher's students and payments only.
-- Settings and the auth account are intentionally left alone.
-- SECURITY INVOKER preserves the caller's role and existing row-level security.
create or replace function public.clear_student_data()
returns jsonb
language sql
security invoker
set search_path = public
as $$
  with deleted_payments as (
    delete from public.payments
    where owner_id = auth.uid()
    returning 1
  ),
  deleted_students as (
    delete from public.students
    where owner_id = auth.uid()
      and (select count(*) from deleted_payments) >= 0
    returning 1
  )
  select jsonb_build_object(
    'students', (select count(*) from deleted_students),
    'payments', (select count(*) from deleted_payments)
  );
$$;

revoke all on function public.clear_student_data() from public;
revoke all on function public.clear_student_data() from anon;
grant execute on function public.clear_student_data() to authenticated;
