-- ============================================================
-- TuitionDesk — database schema, row level security and demo seed
-- Paste this whole file into Supabase → SQL Editor → Run. It is
-- safe to run more than once.
--
-- What it does:
--   1. Creates three tables: profiles, students, payments.
--   2. Turns on row level security so a signed-in teacher can only
--      ever read or write their own rows (owner_id = auth.uid()).
--   3. Creates a profile row automatically for every new signup.
--   4. Adds load_demo_data(): one click fills an empty account with
--      22 fictional students and six months of fee records.
--   5. Puts a length limit on every text column, so one huge string
--      cannot be stored and then rendered or exported everywhere.
-- ============================================================

-- ---------- profiles (one row per teacher account) ----------
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  teacher_name      text not null default '',
  centre_name       text not null default '',
  upi_id            text not null default '',
  qr_code           text not null default '',
  reminder_note     text not null default '',
  reminder_template text,
  theme             text not null default 'light' check (theme in ('light', 'dark')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ---------- QR code picture ----------
-- The teacher's UPI QR, as a data URL, so a reminder can share it. Adding the
-- column is the whole migration; the row level policy above already covers it.
alter table public.profiles add column if not exists qr_code text not null default '';

-- ---------- students ----------
create table if not exists public.students (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 120),
  class_name   text not null default '',
  batch        text not null default '',
  parent_name  text not null default '',
  phone        text not null default '',
  join_date    date not null default current_date,
  monthly_fee  integer not null default 0 check (monthly_fee >= 0),
  archived     boolean not null default false,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, owner_id)
);

-- ---------- archive (inactive) students ----------
-- A student who leaves is archived instead of deleted: they drop out of the
-- billing from the month they were archived in, and every past payment and
-- receipt stays. Adding these columns is the whole migration; the row level
-- security policies above already cover every column of the row.
alter table public.students add column if not exists archived boolean not null default false;
alter table public.students add column if not exists archived_at timestamptz;

-- ---------- payments ----------
-- The composite foreign key (student_id, owner_id) means a payment can
-- only ever point at a student owned by the same teacher.
create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id  uuid not null,
  month       text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount      integer not null check (amount > 0),
  paid_on     date not null default current_date,
  method      text not null default 'Cash',
  note        text not null default '',
  created_at  timestamptz not null default now(),
  constraint payments_student_owner_fkey
    foreign key (student_id, owner_id)
    references public.students (id, owner_id) on delete cascade
);

create index if not exists students_owner_idx on public.students (owner_id);
create index if not exists students_owner_archived_idx on public.students (owner_id, archived);
create index if not exists payments_owner_month_idx on public.payments (owner_id, month);
create index if not exists payments_student_idx on public.payments (student_id);

-- ---------- text length limits ----------
-- Nothing in the database used to stop an over-long string from being
-- stored and then rendered on every screen, printed on a receipt or
-- exported. Every text column now has a ceiling far above anything the
-- app can produce. Each constraint is added NOT VALID and then validated,
-- so this is safe on a database that already holds rows: existing data is
-- checked, never rewritten, and a limit that a row already breaks fails
-- loudly on VALIDATE instead of changing anything.
--
-- qr_code holds the teacher's UPI picture as a data URL. The browser
-- shrinks it to at most 720px and switches to JPEG past 700,000
-- characters, so 1,000,000 is above anything the app can write and no
-- stored QR can be cut off. See migrations/2026-12-28-text-length-limits.sql
-- for the same block with the live measurements behind each number.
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

alter table public.payments drop constraint if exists payments_method_len;
alter table public.payments add constraint payments_method_len check (length(method) <= 40) not valid;
alter table public.payments validate constraint payments_method_len;

alter table public.payments drop constraint if exists payments_note_len;
alter table public.payments add constraint payments_note_len check (length(note) <= 500) not valid;
alter table public.payments validate constraint payments_note_len;

-- ---------- updated_at bookkeeping ----------
create or replace function public.td_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists students_touch on public.students;
create trigger students_touch before update on public.students
  for each row execute function public.td_touch_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.td_touch_updated_at();

-- ---------- owner_id can never be reassigned ----------
create or replace function public.td_freeze_owner()
returns trigger language plpgsql as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id cannot be changed';
  end if;
  return new;
end $$;

drop trigger if exists students_freeze_owner on public.students;
create trigger students_freeze_owner before update on public.students
  for each row execute function public.td_freeze_owner();

drop trigger if exists payments_freeze_owner on public.payments;
create trigger payments_freeze_owner before update on public.payments
  for each row execute function public.td_freeze_owner();

-- ---------- one profile row per new signup ----------
create or replace function public.td_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists td_on_auth_user_created on auth.users;
create trigger td_on_auth_user_created after insert on auth.users
  for each row execute function public.td_handle_new_user();

-- ============================================================
-- Row level security
-- Every table is locked to the signed-in teacher. The database,
-- not the app code, is what keeps one teacher's data away from
-- another's.
-- ============================================================
alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.payments enable row level security;

drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists students_own on public.students;
create policy students_own on public.students
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists payments_own on public.payments;
create policy payments_own on public.payments
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Anonymous visitors get nothing at all.
revoke all on public.profiles from anon;
revoke all on public.students from anon;
revoke all on public.payments from anon;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.students to authenticated;
grant select, insert, update, delete on public.payments to authenticated;

-- ============================================================
-- Demo data: one click fills an empty account with 22 fictional
-- students and six months of fee records. Month keys are relative
-- to today, so the dashboard always shows the last six months.
-- ============================================================
create or replace function public.load_demo_data()
returns void
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_uid  uuid := auth.uid();
  v_base date := date_trunc('month', current_date)::date;
  v_inserted int;
begin
  if v_uid is null then
    raise exception 'You must be signed in.';
  end if;
  if exists (select 1 from public.students where owner_id = v_uid) then
    raise exception 'This account already has students.';
  end if;

  insert into public.students (owner_id, name, class_name, batch, parent_name, phone, join_date, monthly_fee)
  select v_uid, v.name, v.class_name, v.batch, v.parent_name, v.phone,
         least(v.join_date, current_date), v.monthly_fee
  from (values
  (1, 'Aarav Sharma', 'Class 10', 'Batch A', 'Rohit Sharma', '9837033331', '2025-04-08'::date, 3200),
  (2, 'Diya Verma', 'Class 9', 'Batch A', 'Sunita Verma', '9972852114', '2025-04-15'::date, 2800),
  (3, 'Kabir Nair', 'Class 12', 'Batch B', 'Ramesh Nair', '9729300025', '2025-05-02'::date, 4500),
  (4, 'Ishita Rao', 'Class 11', 'Batch B', 'Latha Rao', '9631210476', '2025-06-11'::date, 4200),
  (5, 'Vivaan Gupta', 'Class 11', 'Batch A', 'Manish Gupta', '8801108546', '2025-07-01'::date, 2400),
  (6, 'Ananya Iyer', 'Class 10', 'Batch B', 'Shalini Iyer', '8703640859', '2025-07-19'::date, 3200),
  (7, 'Reyansh Patel', 'Class 10', 'Batch C', 'Bhavesh Patel', '7896161287', '2025-08-04'::date, 2000),
  (8, 'Myra Singh', 'Class 12', 'Batch A', 'Kavita Singh', '7005324462', '2025-08-23'::date, 4500),
  (9, 'Aditya Joshi', 'Class 9', 'Batch C', 'Prakash Joshi', '9181617278', '2025-09-09'::date, 2800),
  (10, 'Saanvi Desai', 'Class 9', 'Batch C', 'Nilesh Desai', '8975040657', '2025-09-27'::date, 1800),
  (11, 'Arjun Mehta', 'Class 11', 'Batch A', 'Deepak Mehta', '9893517468', '2025-10-13'::date, 4200),
  (12, 'Kiara Bose', 'Class 10', 'Batch A', 'Sourav Bose', '9910907856', '2025-11-05'::date, 3200),
  (13, 'Dhruv Kulkarni', 'Class 12', 'Batch B', 'Amit Kulkarni', '9774486801', '2025-11-21'::date, 4500),
  (14, 'Aadhya Reddy', 'Class 11', 'Batch B', 'Srinivas Reddy', '9698886802', '2026-01-12'::date, 2400),
  (15, 'Rudra Yadav', 'Class 9', 'Batch A', 'Vinod Yadav', '8826692080', '2026-02-02'::date, 2800),
  (16, 'Pari Chawla', 'Class 10', 'Batch A', 'Ankit Chawla', '8754869937', '2026-03-16'::date, 2000),
  (17, 'Shaurya Menon', 'Class 11', 'Batch C', 'Hari Menon', '7883139551', '2026-04-07'::date, 4200),
  (18, 'Navya Bhat', 'Class 10', 'Batch C', 'Ganesh Bhat', '7072931464', '2026-05-25'::date, 3200),
  (19, 'Aryan Saxena', 'Class 9', 'Batch A', 'Rakesh Saxena', '9179385787', '2026-06-15'::date, 1800),
  (20, 'Zara Khan', 'Class 12', 'Batch C', 'Imran Khan', '8908178106', '2026-07-08'::date, 4500),
  (21, 'Vihaan Pillai', 'Class 11', 'Batch C', 'Suresh Pillai', '9801263838', '2026-08-19'::date, 2400),
  (22, 'Meera Kapoor', 'Class 9', 'Batch B', 'Rajiv Kapoor', '9904930107', '2026-09-30'::date, 2800)
  ) as v(seq, name, class_name, batch, parent_name, phone, join_date, monthly_fee);

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    raise exception 'Could not add the demo students.';
  end if;

  insert into public.payments (owner_id, student_id, month, amount, paid_on, method, note)
  select v_uid,
         s.id,
         to_char(v_base + ((p.month_offset - 5) || ' months')::interval, 'YYYY-MM'),
         p.amount,
         (v_base + ((p.month_offset - 5) || ' months')::interval + ((p.day - 1) || ' days')::interval)::date,
         p.method,
         p.note
  from (values
  (001, 0, 3200, 3, 'UPI', ''),
  (001, 1, 3200, 9, 'UPI', ''),
  (001, 2, 3200, 3, 'Bank Transfer', ''),
  (001, 3, 3200, 9, 'Bank Transfer', ''),
  (001, 4, 3200, 7, 'UPI', ''),
  (001, 5, 3200, 13, 'UPI', ''),
  (002, 0, 2800, 8, 'Card', ''),
  (002, 0, 2800, 15, 'UPI', 'Advance for next month'),
  (002, 1, 2800, 5, 'Card', ''),
  (002, 2, 2800, 7, 'UPI', ''),
  (002, 3, 2800, 4, 'Card', ''),
  (002, 4, 2800, 5, 'UPI', ''),
  (002, 5, 2800, 6, 'UPI', ''),
  (003, 0, 4500, 10, 'UPI', ''),
  (003, 1, 4500, 8, 'UPI', ''),
  (003, 2, 4500, 8, 'UPI', ''),
  (003, 3, 4500, 2, 'UPI', ''),
  (003, 4, 4500, 2, 'Cash', ''),
  (003, 5, 4500, 4, 'Bank Transfer', ''),
  (004, 0, 4200, 15, 'Cash', 'Paid late'),
  (004, 1, 2100, 19, 'Cash', 'Part payment'),
  (004, 2, 2100, 15, 'Cash', 'Part payment'),
  (004, 3, 2100, 18, 'Cash', 'Part payment'),
  (005, 0, 2400, 5, 'UPI', ''),
  (005, 1, 2400, 8, 'Cash', ''),
  (005, 2, 2400, 8, 'UPI', ''),
  (005, 3, 2400, 5, 'Card', ''),
  (005, 4, 2400, 7, 'UPI', ''),
  (005, 5, 2400, 8, 'Card', ''),
  (006, 0, 3200, 2, 'UPI', ''),
  (006, 0, 3200, 17, 'UPI', 'Advance for next month'),
  (006, 1, 3200, 6, 'Cash', ''),
  (006, 2, 3200, 10, 'UPI', ''),
  (006, 3, 3200, 8, 'UPI', ''),
  (006, 4, 3200, 3, 'Cash', ''),
  (007, 0, 2000, 16, 'Card', 'Paid late'),
  (007, 1, 2000, 16, 'Cash', 'Paid late'),
  (007, 2, 2000, 27, 'Card', 'Paid late'),
  (007, 3, 2000, 20, 'UPI', 'Paid late'),
  (007, 4, 2000, 19, 'UPI', 'Paid late'),
  (007, 5, 1000, 15, 'UPI', 'Part payment'),
  (008, 0, 4500, 9, 'UPI', ''),
  (008, 1, 4500, 5, 'UPI', ''),
  (008, 2, 4500, 5, 'Bank Transfer', ''),
  (008, 3, 4500, 3, 'UPI', ''),
  (008, 3, 4500, 18, 'UPI', 'Advance for next month'),
  (008, 4, 4500, 7, 'UPI', ''),
  (008, 5, 4500, 4, 'UPI', ''),
  (009, 0, 2800, 5, 'Bank Transfer', ''),
  (009, 1, 1700, 7, 'Card', 'Part payment'),
  (009, 2, 1700, 18, 'UPI', 'Part payment'),
  (009, 3, 2800, 10, 'UPI', ''),
  (009, 4, 1700, 11, 'UPI', 'Part payment'),
  (009, 5, 1700, 9, 'UPI', 'Part payment'),
  (010, 0, 1800, 10, 'Cash', ''),
  (010, 0, 1800, 17, 'UPI', 'Advance for next month'),
  (010, 1, 1800, 7, 'Bank Transfer', ''),
  (010, 2, 1800, 2, 'Card', ''),
  (010, 3, 1800, 2, 'Bank Transfer', ''),
  (010, 4, 1800, 5, 'UPI', ''),
  (010, 5, 1800, 10, 'Cash', ''),
  (011, 0, 4200, 9, 'UPI', ''),
  (011, 0, 4200, 14, 'UPI', 'Advance for next month'),
  (011, 1, 4200, 7, 'UPI', ''),
  (011, 2, 4200, 3, 'UPI', ''),
  (011, 3, 4200, 7, 'UPI', ''),
  (011, 4, 4200, 8, 'UPI', ''),
  (011, 5, 4200, 11, 'Bank Transfer', ''),
  (012, 0, 3200, 8, 'Card', ''),
  (012, 1, 3200, 5, 'UPI', ''),
  (012, 2, 3200, 9, 'Card', ''),
  (012, 3, 3200, 6, 'Cash', ''),
  (012, 4, 3200, 9, 'UPI', ''),
  (012, 5, 3200, 3, 'UPI', ''),
  (013, 0, 4500, 14, 'UPI', 'Paid late'),
  (013, 1, 4500, 21, 'Cash', 'Paid late'),
  (013, 2, 4500, 25, 'Bank Transfer', 'Paid late'),
  (013, 3, 4500, 15, 'Bank Transfer', 'Paid late'),
  (013, 4, 4500, 16, 'UPI', 'Paid late'),
  (013, 5, 4500, 10, 'Card', ''),
  (014, 0, 2400, 2, 'UPI', ''),
  (014, 1, 2400, 4, 'Card', ''),
  (014, 2, 2400, 4, 'Bank Transfer', ''),
  (014, 3, 2400, 4, 'UPI', ''),
  (014, 4, 2400, 3, 'Card', ''),
  (014, 5, 1200, 6, 'Bank Transfer', 'Part payment'),
  (015, 0, 2800, 5, 'UPI', ''),
  (015, 1, 2800, 3, 'UPI', ''),
  (015, 2, 2800, 4, 'Cash', ''),
  (015, 3, 2800, 8, 'UPI', ''),
  (015, 4, 2800, 8, 'UPI', ''),
  (015, 5, 2800, 4, 'Card', ''),
  (016, 0, 1000, 20, 'Cash', 'Part payment'),
  (016, 1, 2000, 25, 'UPI', 'Paid late'),
  (016, 2, 1000, 17, 'Cash', 'Part payment'),
  (016, 3, 2000, 25, 'Bank Transfer', 'Paid late'),
  (017, 0, 4200, 6, 'Bank Transfer', ''),
  (017, 0, 4200, 17, 'UPI', 'Advance for next month'),
  (017, 1, 4200, 7, 'UPI', ''),
  (017, 2, 4200, 3, 'Cash', ''),
  (017, 3, 4200, 5, 'UPI', ''),
  (017, 4, 4200, 7, 'UPI', ''),
  (017, 5, 4200, 9, 'Cash', ''),
  (018, 0, 3200, 11, 'UPI', ''),
  (018, 1, 3200, 12, 'Cash', ''),
  (018, 2, 3200, 11, 'Bank Transfer', ''),
  (018, 3, 1900, 9, 'Card', 'Part payment'),
  (018, 4, 3200, 12, 'Bank Transfer', ''),
  (018, 5, 3200, 3, 'Cash', ''),
  (019, 0, 1800, 10, 'UPI', ''),
  (019, 1, 1800, 3, 'UPI', ''),
  (019, 2, 1800, 3, 'Cash', ''),
  (019, 2, 1800, 19, 'UPI', 'Advance for next month'),
  (019, 3, 1800, 10, 'UPI', ''),
  (019, 4, 1800, 2, 'UPI', ''),
  (019, 5, 1800, 11, 'Bank Transfer', ''),
  (020, 0, 4500, 24, 'UPI', 'Paid late'),
  (020, 1, 4500, 19, 'Card', 'Paid late'),
  (020, 2, 4500, 18, 'Cash', 'Paid late'),
  (020, 3, 4500, 21, 'Bank Transfer', 'Paid late'),
  (020, 4, 4500, 15, 'Card', 'Paid late'),
  (021, 1, 2400, 8, 'UPI', ''),
  (021, 2, 2400, 10, 'Cash', ''),
  (021, 3, 1450, 17, 'UPI', 'Part payment'),
  (021, 4, 1450, 5, 'UPI', 'Part payment'),
  (021, 5, 2400, 6, 'UPI', ''),
  (022, 2, 2800, 7, 'Card', ''),
  (022, 3, 2800, 2, 'Cash', ''),
  (022, 4, 2800, 8, 'Card', ''),
  (022, 5, 2800, 3, 'UPI', '')
  ) as p(seq, month_offset, amount, day, method, note)
  join (values
    (1, 'Aarav Sharma'),
    (2, 'Diya Verma'),
    (3, 'Kabir Nair'),
    (4, 'Ishita Rao'),
    (5, 'Vivaan Gupta'),
    (6, 'Ananya Iyer'),
    (7, 'Reyansh Patel'),
    (8, 'Myra Singh'),
    (9, 'Aditya Joshi'),
    (10, 'Saanvi Desai'),
    (11, 'Arjun Mehta'),
    (12, 'Kiara Bose'),
    (13, 'Dhruv Kulkarni'),
    (14, 'Aadhya Reddy'),
    (15, 'Rudra Yadav'),
    (16, 'Pari Chawla'),
    (17, 'Shaurya Menon'),
    (18, 'Navya Bhat'),
    (19, 'Aryan Saxena'),
    (20, 'Zara Khan'),
    (21, 'Vihaan Pillai'),
    (22, 'Meera Kapoor')
  ) as m(seq, name) on m.seq = p.seq
  join public.students s on s.owner_id = v_uid and s.name = m.name;

  update public.profiles
     set centre_name = case when centre_name = '' then 'Bright Path Tuition Centre' else centre_name end,
         teacher_name = case when teacher_name = '' then 'Demo Teacher' else teacher_name end,
         upi_id = case when upi_id = '' then 'brightpath@okhdfcbank' else upi_id end,
         reminder_note = case when reminder_note = '' then 'Please pay before the 10th of the month.' else reminder_note end
   where id = v_uid;
end
$fn$;

grant execute on function public.load_demo_data() to authenticated;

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

-- ============================================================
-- Delete my account: removes every row this teacher owns and the
-- login itself. Called from the app's Settings screen.
--
-- Copied from the live database (Database -> Functions -> delete_my_account)
-- so a rebuild from this file cannot leave Delete account calling a function
-- that does not exist. SECURITY DEFINER is required: the function deletes from
-- auth.users, which the caller cannot do directly.
-- ============================================================
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.';
  end if;
  delete from public.payments where owner_id = v_uid;
  delete from public.students where owner_id = v_uid;
  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;
end
$fn$;

revoke all on function public.delete_my_account() from public;
revoke all on function public.delete_my_account() from anon;
grant execute on function public.delete_my_account() to authenticated;
