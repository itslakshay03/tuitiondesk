# TuitionDesk

A fee management dashboard for private tuition teachers and small coaching centres. Track students, record monthly fees, print receipts, send WhatsApp reminders and export your records.

**Live demo:** https://itslakshay03.github.io/tuitiondesk/ — open it, no sign-up needed.

## What it does

- **Dashboard** — total students, expected fees, collected, pending, paid/unpaid counts and collection rate for the selected month, a 6-month collection bar chart, a paid-vs-pending donut, recent payments and overdue students.
- **Students** — add, edit and delete students with name, class, batch, parent name, phone, joining date and monthly fee. Search by name/parent/phone and filter by class, batch or payment status. Each student has a history drawer with every payment. A student who stops coming can be **archived** instead of deleted: they drop out of this month's expected fees and out of pending, their past payments and receipts stay, and **Show archived** lists them so they can be restored.
- **Fee collection** — month-by-month tracking with Paid / Partially Paid / Unpaid status, payment amount, date and method (UPI, Cash, Bank Transfer, Card, Cheque), automatic remaining balance and overdue detection. When money is still due, one tap records the full remaining amount for that month, today, by UPI; **Other amount** opens the full form for a part payment, another method, a back-dated entry or a note.
- **Reminders** — one tap opens WhatsApp with a pre-filled, editable message for the student's parent, including any earlier dues. **Send QR** shares your own UPI QR code picture through the phone's share sheet (WhatsApp takes text through a link but not an image).
- **Receipts** — a printable fee receipt (Print / Save as PDF) and a downloadable self-contained HTML copy.
- **Data** — CSV export for students and payments, JSON backup and restore, load or remove demo data. Student and payment records are stored in the signed-in teacher's Supabase account. Settings are separate, and removing demo data clears all students and payments for that account while keeping the settings and login.

## Tech

Plain HTML, CSS and JavaScript — no build step, no dependencies, no backend, no paid services. Charts are hand-drawn SVG. Data lives in `localStorage` under the key `tuitiondesk.v1`.

```
index.html
assets/styles.css     design tokens, layout, light + dark themes, print styles
assets/data.js        deterministic demo seed (22 students, 6 months of records)
assets/core.js        storage, selectors, formatting, icons
assets/views.js       app shell, dashboard, charts
assets/pages.js       students and fee collection pages
assets/detail.js      reminders, settings, student drawer, modals, receipts
assets/app.js         routing and event wiring
```

## Database

`schema.sql` creates the tables, the row level security policies and the demo-data function; it is safe to run more than once. Later changes live in `migrations/` and are run the same way, in Supabase → SQL Editor:

- `migrations/2026-12-16-students-archived.sql` — adds the `archived` / `archived_at` columns to `students` (archive instead of delete).
- `migrations/2026-12-16-clear-student-data.sql` — adds `clear_student_data()`, which atomically deletes only the signed-in account's students and payments.
- `migrations/2026-12-18-profile-qr-code.sql` — adds `profiles.qr_code`, where the teacher's uploaded UPI QR picture is kept.

## Run locally

Any static server works:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy

Upload the folder to any static host (Netlify, Vercel, GitHub Pages). There is nothing to build.

## Demo data

All 22 sample students, parents, phone numbers and payments are fictional. Phone numbers are generated and not real. Loading demo data only works on an account with no students. Remove demo data in Settings permanently clears all students and payments for the signed-in account; it does not remove Settings or the login.

## Notes

- WhatsApp reminders open `wa.me` with the message pre-filled; the teacher still presses send in WhatsApp.
- Receipts print through the browser's print dialog, so "Save as PDF" is available on every device.
- Data stays in the browser it was entered in. Use Backup / Restore to move it.

---

_Push pipeline verified: 29 Dec 2026._
