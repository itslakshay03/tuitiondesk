# TuitionDesk

Fee management for private tuition teachers and small coaching centres. A teacher signs up with their own email and password, gets their own workspace, and sees only their own students and payments. It tracks month-by-month fees, records part payments, sends WhatsApp reminders carrying the teacher's own UPI QR, prints receipts and exports everything to CSV.

**Live app:** https://itslakshay03.github.io/tuitiondesk/
Sign up with any email to get your own account, then **Settings → Load demo data** fills it with 22 fictional students and six months of fee records.

## What it is for

Small tuition teachers usually run the month on a notebook and WhatsApp: who has paid, who is short, which parent to nudge. TuitionDesk is that notebook with the arithmetic done for you. It is deliberately narrow: one teacher, their students, their money. No payment gateway, no subscription, no analytics.

## Features

- **Dashboard**: total students, expected fees, collected, pending, paid/unpaid counts and collection rate for the selected month, a 6-month collection bar chart, a paid-vs-pending donut, recent payments and overdue students.
- **Students**: add, edit and delete students with name, class, batch, parent name, phone, joining date and monthly fee. Search by name/parent/phone and filter by class, batch or payment status. Each student has a history drawer with every payment. A student who stops coming can be **archived** instead of deleted: they drop out of this month's expected fees and out of pending, their past payments and receipts stay, and **Show archived** lists them so they can be restored.
- **Fee collection**: month-by-month tracking with Paid / Partially Paid / Unpaid status, payment amount, date and method (UPI, Cash, Bank Transfer, Card, Cheque), automatic remaining balance and overdue detection. When money is still due, one tap records the full remaining amount for that month, today, by UPI; **Other amount** opens the full form for a part payment, another method, a back-dated entry or a note. The one-tap fee record can be undone from the toast it raises.
- **Reminders**: one tap opens WhatsApp with a pre-filled, editable message for the student's parent, including any earlier dues. **Send QR** shares the teacher's own UPI QR picture through the phone's share sheet (WhatsApp takes text through a link but not an image).
- **Receipts**: a printable fee receipt (Print / Save as PDF) and a downloadable self-contained HTML copy.
- **Accounts**: email and password sign-up, sign-in, password reset by email, sign out, delete account.
- **Data**: CSV export for students and payments, JSON backup and restore, load or remove demo data.
- **Interface**: dark mode, mobile layout, print styles.

## Multi-tenancy and security

- `schema.sql` creates `profiles`, `students` and `payments` and turns on row level security, so a signed-in teacher can only select, insert, update or delete rows where `owner_id = auth.uid()`. New rows take their owner from `auth.uid()`, never from a value the client sends.
- `payments` carries `(student_id, owner_id)` as a composite foreign key, so a payment can never attach to another teacher's student even if an id is guessed.
- Text columns have length limits, so one huge string cannot be stored and then rendered or exported everywhere.
- `config.js` holds the Supabase URL and the publishable key only. That key is public by design; the policies are what protect the data. The service-role key is never in the browser.
- `tests/security.js` runs on every push (`.github/workflows/security.yml`) and locally with `node tests/security.js`. It loads the app's own files into a fake browser, with no network and no database, and checks the attacks that had to be fixed on 2026-12-28: a CSV cell that could become a live formula in Excel or Sheets, a URL that could sign someone in, a password-reset link that could replace another account's session, and any third-party origin or secret key in the page.

## Stack

| Layer | What it is |
| --- | --- |
| Front end | Plain HTML, CSS and JavaScript. No build step, no bundler, no framework. Charts are hand-drawn SVG. |
| Data and auth | Supabase: Postgres, Auth and Row Level Security, called over its HTTP API (PostgREST and GoTrue) from `assets/cloud.js`, with no SDK. |
| Email | Supabase Auth sends the confirmation and password-reset mail through Brevo SMTP. |
| Hosting | GitHub Pages, at `itslakshay03.github.io/tuitiondesk`. |

```
index.html
config.js             Supabase project URL and publishable key
assets/styles.css     design tokens, layout, light + dark themes, print styles
assets/authview.js    sign-up, sign-in, password reset, account screens
assets/cloud.js       Supabase auth and data access, session handling, backup and restore
assets/core.js        storage, selectors, formatting, CSV, icons
assets/data.js        deterministic demo seed (22 students, 6 months of records)
assets/views.js       app shell, dashboard, charts
assets/pages.js       students and fee collection pages
assets/detail.js      reminders, settings, student drawer, modals, receipts
assets/app.js         routing and event wiring
schema.sql            tables, row level security policies, demo-data function
migrations/           later schema changes, run in Supabase → SQL Editor
tests/security.js     security regression suite, run in CI
.github/workflows/    security.yml (the test suite), supabase-keepalive.yml
```

## Database setup

`schema.sql` creates the tables, the row level security policies and the demo-data function; it is safe to run more than once. Later changes live in `migrations/` and are run the same way, in Supabase → SQL Editor:

- `migrations/2026-12-16-students-archived.sql` adds the `archived` / `archived_at` columns to `students` (archive instead of delete).
- `migrations/2026-12-16-clear-student-data.sql` adds `clear_student_data()`, which atomically deletes only the signed-in account's students and payments.
- `migrations/2026-12-18-profile-qr-code.sql` adds `profiles.qr_code`, where the teacher's uploaded UPI QR picture is kept.

## Run locally

Any static server works:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Point `config.js` at your own Supabase project, and run `schema.sql` in its SQL Editor.

## Deploy

Push to `main`; GitHub Pages serves the folder. There is nothing to build, and any static host works the same way.

## Demo data

All 22 sample students, parents, phone numbers and payments are fictional. Phone numbers are generated and not real. Loading demo data only works on an account with no students. Remove demo data in Settings permanently clears all students and payments for the signed-in account; it does not remove the settings or the login.

## Notes

- WhatsApp reminders open `wa.me` with the message pre-filled; the teacher still presses send in WhatsApp.
- Receipts print through the browser's print dialog, so "Save as PDF" is available on every device.
- Payments are recorded by the teacher. There is no gateway: money is collected by UPI or cash and the month is marked paid here.
- Settings (teacher name, centre name, UPI id, QR picture, reminder template) live in the teacher's `profiles` row, so they follow the account across devices.
