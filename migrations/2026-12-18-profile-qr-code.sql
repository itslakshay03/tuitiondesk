-- ============================================================
-- TuitionDesk migration: the teacher's UPI QR code picture
-- Run once in Supabase -> SQL Editor. Safe to run more than once.
--
-- Why: a reminder can go out with the teacher's own UPI QR, so the
-- parent can pay without asking for the number again. WhatsApp will
-- not carry a picture through a text link, so the app shares the
-- image through the phone's share sheet instead.
--
-- The picture is stored on the teacher's own profile row as a data
-- URL. The browser shrinks it to at most 720px before saving, so the
-- row stays small and the QR stays sharp enough to scan.
--
-- Row level security is unchanged: the existing policy on
-- public.profiles is row level (id = auth.uid()), so it already
-- covers the new column.
-- ============================================================

alter table public.profiles add column if not exists qr_code text not null default '';

comment on column public.profiles.qr_code is 'UPI QR code picture as a data URL; empty when the teacher has not uploaded one.';
