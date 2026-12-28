-- ============================================================
-- TuitionDesk migration: length limits on every text column
-- Run once in Supabase -> SQL Editor. Safe to run more than once.
--
-- Why: the app is the only thing that writes these rows, but nothing in
-- the database stopped an over-long string (a megabyte note, a name with
-- 100,000 characters) from being stored and then rendered on every
-- screen, put in a receipt, or exported. Each text column now has a
-- ceiling far above anything the app can produce.
--
-- Safe on the existing database: every constraint is added NOT VALID
-- first (no rewrite, no scan while the lock is held), then VALIDATE
-- CONSTRAINT checks the rows that are already there. If an existing row
-- were over a limit, VALIDATE fails and names the constraint: nothing is
-- changed or deleted, the constraint stays in place but unvalidated, and
-- the limit can be raised and validated again.
--
-- Measured on the live database before this ran (28 Dec 2026):
--   profiles   9 rows: teacher_name 13, centre_name 26, upi_id 21,
--                      qr_code 0 (no QR stored yet), reminder_note 40,
--                      reminder_template 109
--   students  98 rows: name 17, class_name 8, batch 7, parent_name 14,
--                      phone 10
--   payments 526 rows: month 7, method 13, note 22
-- Every limit below is at least ten times the longest value stored.
--
-- qr_code is the teacher's UPI picture as a data URL. The browser shrinks
-- it to at most 720px and switches to JPEG when the data URL passes
-- 700,000 characters, so 1,000,000 sits above anything the app can
-- write, and no stored QR can be cut off (there are none yet: the
-- longest is 0 characters).
-- ============================================================

-- ---------- profiles ----------
alter table public.profiles drop constraint if exists profiles_teacher_name_len;
alter table public.profiles add constraint profiles_teacher_name_len check (length(teacher_name) <= 120) not valid;
alter table public.profiles validate constraint profiles_teacher_name_len;

alter table public.profiles drop constraint if exists profiles_centre_name_len;
alter table public.profiles add constraint profiles_centre_name_len check (length(centre_name) <= 160) not valid;
alter table public.profiles validate constraint profiles_centre_name_len;

alter table public.profiles drop constraint if exists profiles_upi_id_len;
alter table public.profiles add constraint profiles_upi_id_len check (length(upi_id) <= 120) not valid;
alter table public.profiles validate constraint profiles_upi_id_len;

alter table public.profiles drop constraint if exists profiles_qr_code_len;
alter table public.profiles add constraint profiles_qr_code_len check (length(qr_code) <= 1000000) not valid;
alter table public.profiles validate constraint profiles_qr_code_len;

alter table public.profiles drop constraint if exists profiles_reminder_note_len;
alter table public.profiles add constraint profiles_reminder_note_len check (length(reminder_note) <= 2000) not valid;
alter table public.profiles validate constraint profiles_reminder_note_len;

alter table public.profiles drop constraint if exists profiles_reminder_template_len;
alter table public.profiles add constraint profiles_reminder_template_len check (length(reminder_template) <= 2000) not valid;
alter table public.profiles validate constraint profiles_reminder_template_len;

-- ---------- students ----------
-- name already has length(btrim(name)) between 1 and 120 from the first schema.
alter table public.students drop constraint if exists students_class_name_len;
alter table public.students add constraint students_class_name_len check (length(class_name) <= 60) not valid;
alter table public.students validate constraint students_class_name_len;

alter table public.students drop constraint if exists students_batch_len;
alter table public.students add constraint students_batch_len check (length(batch) <= 60) not valid;
alter table public.students validate constraint students_batch_len;

alter table public.students drop constraint if exists students_parent_name_len;
alter table public.students add constraint students_parent_name_len check (length(parent_name) <= 120) not valid;
alter table public.students validate constraint students_parent_name_len;

alter table public.students drop constraint if exists students_phone_len;
alter table public.students add constraint students_phone_len check (length(phone) <= 20) not valid;
alter table public.students validate constraint students_phone_len;

-- ---------- payments ----------
-- month already has the '^[0-9]{4}-(0[1-9]|1[0-2])$' check from the first schema.
alter table public.payments drop constraint if exists payments_method_len;
alter table public.payments add constraint payments_method_len check (length(method) <= 40) not valid;
alter table public.payments validate constraint payments_method_len;

alter table public.payments drop constraint if exists payments_note_len;
alter table public.payments add constraint payments_note_len check (length(note) <= 500) not valid;
alter table public.payments validate constraint payments_note_len;
