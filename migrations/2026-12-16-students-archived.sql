-- ============================================================
-- TuitionDesk migration: archive (inactive) students
-- Run once in Supabase -> SQL Editor. Safe to run more than once.
--
-- Why: a student who stops coming should not be deleted, because
-- deleting removes their payment history and leaves old months
-- looking short. Archiving marks them inactive instead:
--   * they drop out of "expected this month" and out of pending
--     from the month they were archived in,
--   * their earlier months, payments and receipts stay exactly
--     as they were,
--   * they can be restored at any time.
--
-- Row level security is unchanged: the existing policies on
-- public.students are row level (owner_id = auth.uid()), so they
-- already cover the new columns.
-- ============================================================

alter table public.students add column if not exists archived boolean not null default false;
alter table public.students add column if not exists archived_at timestamptz;

comment on column public.students.archived is 'True when the student has left: not billed, history kept.';
comment on column public.students.archived_at is 'When the student was archived; billing stops from this month.';

create index if not exists students_owner_archived_idx on public.students (owner_id, archived);

-- Existing rows are all active, which the column default already gives them.
