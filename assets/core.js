/* TuitionDesk — core: state, storage, helpers, icons */
(function () {
  "use strict";


  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  /* ---------------- utilities ---------------- */

  function pad2(n) { return String(n).padStart(2, "0"); }

  function monthKeyOf(date) { return date.getFullYear() + "-" + pad2(date.getMonth() + 1); }

  function currentMonthKey() { return monthKeyOf(new Date()); }

  // The database stores a fee month as text and only accepts a zero-padded
  // "YYYY-MM" (check constraint payments_month_check). Everything that turns a
  // month into a row value goes through here, so a stray "2024-1" or a broken
  // picker value can never reach the server.
  function isMonthKey(value) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value == null ? "" : value)); }

  function normaliseMonth(value, fallback) {
    var raw = String(value == null ? "" : value).trim();
    if (isMonthKey(raw)) return raw;
    var loose = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (loose) {
      var m = Number(loose[2]);
      if (m >= 1 && m <= 12) return loose[1] + "-" + pad2(m);
    }
    return fallback || currentMonthKey();
  }

  // Nothing ahead of today: a fee month in the future is not a thing this app
  // shows or writes.
  function clampMonth(value, fallback) {
    var month = normaliseMonth(value, fallback);
    var now = currentMonthKey();
    return month > now ? now : month;
  }

  function monthLabel(key, short) {
    var parts = String(key).split("-");
    var m = Number(parts[1]) - 1;
    var name = MONTH_NAMES[m] || "";
    if (!name) return String(key);
    return short ? name.slice(0, 3) + " " + parts[0].slice(2) : name + " " + parts[0];
  }

  function shiftMonth(key, delta) {
    var parts = normaliseMonth(key).split("-");
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1 + delta, 1);
    return monthKeyOf(d);
  }

  function money(amount, opts) {
    var n = Number(amount) || 0;
    var rounded = Math.round(n);
    var text = rounded.toLocaleString("en-IN");
    if (opts && opts.plain) return text;
    return "₹" + text;
  }

  // "1 student" / "3 students": keeps counts grammatical in customer-facing copy.
  function plural(count, singular, pluralForm) {
    var n = Number(count) || 0;
    return n + " " + (Math.abs(n) === 1 ? singular : (pluralForm || singular + "s"));
  }

  function moneyShort(amount) {
    var n = Number(amount) || 0;
    if (Math.abs(n) >= 10000000) return "₹" + (n / 10000000).toFixed(n % 10000000 === 0 ? 0 : 1) + "Cr";
    if (Math.abs(n) >= 100000) return "₹" + (n / 100000).toFixed(n % 100000 === 0 ? 0 : 1) + "L";
    if (Math.abs(n) >= 1000) return "₹" + (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + "k";
    return "₹" + n;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var parts = String(iso).split("-");
    if (parts.length < 3) return iso;
    return Number(parts[2]) + " " + MONTH_NAMES[Number(parts[1]) - 1].slice(0, 3) + " " + parts[0];
  }

  function fmtDateShort(iso) {
    if (!iso) return "—";
    var parts = String(iso).split("-");
    if (parts.length < 3) return iso;
    return Number(parts[2]) + " " + MONTH_NAMES[Number(parts[1]) - 1].slice(0, 3);
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function uid(prefix) {
    return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function digitsOnly(v) { return String(v || "").replace(/\D/g, ""); }

  function waNumber(phone) {
    var d = digitsOnly(phone);
    if (d.length === 10) d = "91" + d;
    return d;
  }

  /* ---------------- storage ---------------- */

  function emptyDB() {
    return {
      version: 2,
      settings: {
        teacherName: "",
        centreName: "",
        upiId: "",
        qrCode: "",
        reminderNote: "",
        reminderTemplate: "",
        theme: (window.TDCloud && window.TDCloud.localTheme()) || "light"
      },
      students: [],
      payments: []
    };
  }

  // Used when restoring a JSON backup downloaded from an older version.
  function normalise(raw) {
    var db = raw && typeof raw === "object" ? raw : {};
    var out = {
      version: 2,
      settings: Object.assign({
        teacherName: "",
        centreName: "",
        upiId: "",
        qrCode: "",
        reminderNote: "",
        reminderTemplate: "",
        theme: "light"
      }, db.settings || {}),
      students: Array.isArray(db.students) ? db.students : [],
      payments: Array.isArray(db.payments) ? db.payments : []
    };
    out.students = out.students.filter(function (s) { return s && s.id && s.name; }).map(function (s) {
      return {
        id: String(s.id),
        name: String(s.name),
        className: String(s.className || ""),
        batch: String(s.batch || ""),
        parentName: String(s.parentName || ""),
        phone: String(s.phone || ""),
        joinDate: String(s.joinDate || todayISO()),
        monthlyFee: Math.max(0, Math.round(Number(s.monthlyFee) || 0)),
        archived: !!s.archived,
        archivedAt: s.archived ? String(s.archivedAt || "") : ""
      };
    });
    var ids = {};
    out.students.forEach(function (s) { ids[s.id] = true; });
    out.payments = out.payments.filter(function (p) {
      return p && p.id && p.studentId && ids[p.studentId] && /^\d{4}-\d{2}$/.test(String(p.month));
    }).map(function (p) {
      return {
        id: String(p.id),
        studentId: String(p.studentId),
        month: String(p.month),
        amount: Math.max(0, Math.round(Number(p.amount) || 0)),
        date: String(p.date || (p.month + "-01")),
        method: String(p.method || "Cash"),
        note: String(p.note || "")
      };
    });
    return out;
  }

  /* ---------------- state ---------------- */

  var db = null;
  var ui = {
    route: "dashboard",
    feeMonth: currentMonthKey(),
    search: "",
    classFilter: "",
    batchFilter: "",
    statusFilter: "",
    navOpen: false,
    modal: null,
    drawerStudentId: null,
    showArchived: false
  };

  /* ---------------- selectors ---------------- */

  function getStudent(id) {
    return db.students.find(function (s) { return s.id === id; }) || null;
  }

  function activeStudents() {
    return db.students.filter(function (s) { return !s.archived; });
  }

  function archivedStudents() {
    return db.students.filter(function (s) { return !!s.archived; });
  }

  // The month a student was archived in, as "YYYY-MM". Empty for active students.
  function archivedMonthOf(student) {
    if (!student || !student.archived) return "";
    var month = String(student.archivedAt || "").slice(0, 7);
    return /^\d{4}-\d{2}$/.test(month) ? month : currentMonthKey();
  }

  // A student counts for a month if they were still studying in it: someone
  // archived in December is billed up to November, and not from December on.
  function activeInMonth(student, month) {
    var archivedMonth = archivedMonthOf(student);
    return !archivedMonth || month < archivedMonth;
  }

  function paymentsFor(studentId, month) {
    return db.payments.filter(function (p) {
      return p.studentId === studentId && (!month || p.month === month);
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  function paidAmount(studentId, month) {
    return paymentsFor(studentId, month).reduce(function (sum, p) { return sum + p.amount; }, 0);
  }

  // The month a student's fees start: their joining month. Nothing is billed,
  // owed or shown before it. A student with no date on record falls back to the
  // first month they have a payment for, then the month the row was created,
  // then this month - never to a month before they existed.
  function joinMonthOf(student) {
    if (!student) return currentMonthKey();
    var raw = String(student.joinDate || "").slice(0, 7);
    if (isMonthKey(raw)) return raw;
    var loose = String(student.joinDate || "").match(/^(\d{4})-(\d{1,2})/);
    if (loose && Number(loose[2]) >= 1 && Number(loose[2]) <= 12) return loose[1] + "-" + pad2(Number(loose[2]));
    var earliest = "";
    db.payments.forEach(function (p) {
      if (p.studentId !== student.id || !isMonthKey(p.month)) return;
      if (!earliest || p.month < earliest) earliest = p.month;
    });
    if (earliest) return earliest;
    var created = String(student.createdAt || "").slice(0, 7);
    if (isMonthKey(created)) return created;
    return currentMonthKey();
  }

  function studentMonth(student, month) {
    var fee = student.monthlyFee;
    var paid = paidAmount(student.id, month);
    var remaining = Math.max(0, fee - paid);
    var status = paid <= 0 ? "unpaid" : remaining === 0 ? "paid" : "partial";
    var list = paymentsFor(student.id, month);
    var last = list.length ? list[list.length - 1] : null;
    var joinMonth = joinMonthOf(student);
    var joined = joinMonth <= month;
    return {
      student: student, month: month, fee: fee, paid: paid, remaining: remaining,
      status: status, payments: list, lastPayment: last, joined: joined,
      archived: !!student.archived, active: activeInMonth(student, month),
      overpaid: Math.max(0, paid - fee)
    };
  }

  function monthRows(month) {
    return db.students
      .filter(function (s) { return joinMonthOf(s) <= month; })
      .filter(function (s) { return activeInMonth(s, month); })
      .map(function (s) { return studentMonth(s, month); })
      .sort(function (a, b) { return a.student.name.localeCompare(b.student.name); });
  }

  function monthTotals(month) {
    var rows = monthRows(month);
    var t = { expected: 0, collected: 0, pending: 0, paid: 0, partial: 0, unpaid: 0, count: rows.length, archivedCollected: 0 };
    var billed = {};
    rows.forEach(function (r) {
      billed[r.student.id] = true;
      t.expected += r.fee;
      t.collected += Math.min(r.paid, r.fee);
      t.pending += r.remaining;
      if (r.status === "paid") t.paid += 1;
      else if (r.status === "partial") t.partial += 1;
      else t.unpaid += 1;
    });
    // Money that came in for this month from a student who has since left is
    // still money collected: the fee was really paid. They stay out of expected
    // and pending, because they are no longer studying.
    db.payments.forEach(function (p) {
      if (p.month !== month || billed[p.studentId]) return;
      var student = getStudent(p.studentId);
      if (student && student.archived) t.archivedCollected += p.amount;
    });
    t.collected += t.archivedCollected;
    t.percent = t.expected ? Math.min(100, Math.round((t.collected / t.expected) * 100)) : 0;
    return t;
  }

  function billingStart() {
    if (!db || !db.payments.length) return currentMonthKey();
    var first = db.payments[0].month;
    db.payments.forEach(function (p) { if (p.month < first) first = p.month; });
    return first;
  }

  function overdueRows(upToMonth) {
    var months = [];
    var m = shiftMonth(upToMonth, -1);
    var start = billingStart();
    var guard = 0;
    // Look back at most 12 months, and never before the first month on record.
    while (guard < 12 && m >= start) {
      months.push(m);
      m = shiftMonth(m, -1);
      guard += 1;
    }
    var out = [];
    db.students.forEach(function (s) {
      // A student who has left is not chased for old dues; restore them first
      // if you still need to collect.
      if (s.archived) return;
      months.forEach(function (month) {
        var row = studentMonth(s, month);
        if (row.joined && row.remaining > 0) out.push(row);
      });
    });
    return out.sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : 0; });
  }

  // What one student still owes for the months before the one in view: newest
  // first, at most a year back, never before the first month on record. These
  // are kept out of the month's totals on purpose - a November due belongs to
  // November - but they are shown next to the student so nothing gets lost.
  function duesBefore(student, month) {
    var out = [];
    if (!student || student.archived) return out;
    var start = billingStart();
    var joinMonth = joinMonthOf(student);
    var m = shiftMonth(month, -1);
    var guard = 0;
    while (guard < 12 && m >= start) {
      if (!joinMonth || joinMonth <= m) {
        var row = studentMonth(student, m);
        if (row.remaining > 0) out.push({ month: m, amount: row.remaining });
      }
      m = shiftMonth(m, -1);
      guard += 1;
    }
    return out;
  }

  function overdueByStudent(upToMonth) {
    var map = {};
    overdueRows(upToMonth).forEach(function (r) {
      if (!map[r.student.id]) map[r.student.id] = { student: r.student, months: [], amount: 0 };
      map[r.student.id].months.push(r.month);
      map[r.student.id].amount += r.remaining;
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }

  // Newest first. Pass a month to keep only the payments recorded against it.
  function recentPayments(limit, month) {
    return db.payments.filter(function (p) { return !month || p.month === month; }).sort(function (a, b) {
      if (a.date === b.date) return a.id < b.id ? 1 : -1;
      return a.date < b.date ? 1 : -1;
    }).slice(0, limit || 6);
  }

  function lastMonths(endMonth, count) {
    var out = [];
    for (var i = count - 1; i >= 0; i--) out.push(shiftMonth(endMonth, -i));
    return out;
  }

  // Canonical student choices. Filters start with these even when no current
  // student uses one, then append legacy/custom values already in the account
  // so old records remain visible and can still be filtered without rewriting.
  var CLASS_OPTIONS = ["Class 9", "Class 10", "Class 11", "Class 12"];
  var BATCH_OPTIONS = ["Batch A", "Batch B", "Batch C"];

  function filterPool() {
    return ui.showArchived ? db.students : activeStudents();
  }

  function listedValues(canonical, field) {
    var extras = Array.from(new Set(filterPool().map(function (s) { return s[field]; }).filter(function (value) {
      return value && canonical.indexOf(value) === -1;
    }))).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    return canonical.concat(extras);
  }

  function classList() { return listedValues(CLASS_OPTIONS, "className"); }

  function batchList() { return listedValues(BATCH_OPTIONS, "batch"); }

  function collectionStats() {
    var month = ui.feeMonth;
    var t = monthTotals(month);
    return { total: activeStudents().length, archived: archivedStudents().length, month: month, totals: t };
  }

  /* ---------------- theme ---------------- */

  function applyTheme(theme) {
    var value = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", value);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", value === "dark" ? "#0b1320" : "#f7f6f3");
  }

  /* ---------------- downloads ---------------- */

  function downloadFile(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      return true;
    } catch (err) {
      return false;
    }
  }

  // A spreadsheet reads a cell that starts with =, +, -, @, a tab or a carriage
  // return as a formula, so a student called "=HYPERLINK(...)" or a note
  // starting with "+" would run when the exported file is opened. A leading
  // apostrophe makes the cell plain text; Excel, Sheets and LibreOffice all
  // hide it, and the cell still reads the same.
  var CSV_FORMULA_START = /^[=+\-@\t\r]/;

  function csvCell(cell) {
    var text = cell == null ? "" : String(cell);
    if (typeof cell === "string" && CSV_FORMULA_START.test(text)) text = "'" + text;
    if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function toCSV(rows) {
    return rows.map(function (row) {
      return row.map(csvCell).join(",");
    }).join("\r\n");
  }

  /* ---------------- icons ---------------- */

  var svg = function (path, extra) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || "") + ">" + path + "</svg>";
  };

  var icons = {
    dashboard: svg('<rect x="3" y="3" width="7" height="9" rx="1.6"/><rect x="14" y="3" width="7" height="5" rx="1.6"/><rect x="14" y="12" width="7" height="9" rx="1.6"/><rect x="3" y="16" width="7" height="5" rx="1.6"/>'),
    students: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
    fees: svg('<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20"/><path d="M6 15h4"/>'),
    reminders: svg('<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>'),
    settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    plus: svg('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    trash: svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/>'),
    close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    chevronLeft: svg('<path d="m15 18-6-6 6-6"/>'),
    chevronRight: svg('<path d="m9 18 6-6-6-6"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    alert: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
    download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>'),
    upload: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 8 5-5 5 5"/><path d="M12 3v12"/>'),
    qr: svg('<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><path d="M14 14h3v3h-3z"/><path d="M20 14v.01"/><path d="M20 20v.01"/><path d="M14 20v.01"/>'),
    print: svg('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 17h12v4H6z"/>'),
    whatsapp: svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.6 7.4L3 21l2.2-5.3A8.4 8.4 0 1 1 21 11.5z"/><path d="M8.6 9.2c0 3 2.2 5.2 5.2 5.2.6 0 1.2-.5 1.2-1l-1.3-.8-1 .7a4 4 0 0 1-2-2l.7-1-.8-1.3c-.5 0-1 .6-1 1.2z"/>'),
    receipt: svg('<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6"/><path d="M9 12h6"/>'),
    trend: svg('<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
    wallet: svg('<path d="M3 8a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M16 12h4v4h-4a2 2 0 0 1 0-4z"/>'),
    users: svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    menu: svg('<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>'),
    sun: svg('<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    moon: svg('<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.5 6.5 0 0 0 9.8 9.8z"/>'),
    refresh: svg('<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>'),
    copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
    history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 8v4l3 2"/>'),
    archive: svg('<rect x="3" y="4" width="18" height="4" rx="1.4"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>'),
    eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
    // The TD monogram: an ink tile with off-white letterforms. Colours come from
    // CSS variables so the tile flips to off-white on dark instead of turning
    // into a white blob. Drawn as geometry, not text, so it stays sharp.
    brand: '<svg viewBox="0 0 64 64" role="img" aria-label="TuitionDesk" focusable="false">' +
      '<rect width="64" height="64" rx="14" fill="var(--mark-tile)" stroke="var(--mark-edge)" stroke-width="1.6"/>' +
      '<g fill="var(--mark-letter)" transform="translate(-0.8,0)">' +
        '<rect x="11.6" y="19.2" width="18.4" height="5.4" rx="1.8"/>' +
        '<rect x="18.1" y="19.2" width="5.4" height="25.6" rx="1.8"/>' +
        '<rect x="35.6" y="19.2" width="5.4" height="25.6" rx="1.8"/>' +
        '<path fill-rule="evenodd" d="M41 19.2 H45.4 A9.6 12.8 0 0 1 45.4 44.8 H41 Z M41 24.8 H45.4 A5.4 7.2 0 0 1 45.4 39.2 H41 Z"/>' +
      "</g></svg>"
  };

  /* ---------------- expose ---------------- */

  window.TD = {
    MONTH_NAMES: MONTH_NAMES,
    icons: icons,
    monthKeyOf: monthKeyOf,
    currentMonthKey: currentMonthKey,
    isMonthKey: isMonthKey,
    normaliseMonth: normaliseMonth,
    clampMonth: clampMonth,
    monthLabel: monthLabel,
    shiftMonth: shiftMonth,
    money: money,
    plural: plural,
    moneyShort: moneyShort,
    fmtDate: fmtDate,
    fmtDateShort: fmtDateShort,
    todayISO: todayISO,
    esc: esc,
    initials: initials,
    uid: uid,
    digitsOnly: digitsOnly,
    waNumber: waNumber,
    normalise: normalise,
    emptyDB: emptyDB,
    applyTheme: applyTheme,
    downloadFile: downloadFile,
    toCSV: toCSV,
    getStudent: getStudent,
    activeStudents: activeStudents,
    archivedStudents: archivedStudents,
    archivedMonthOf: archivedMonthOf,
    activeInMonth: activeInMonth,
    paymentsFor: paymentsFor,
    paidAmount: paidAmount,
    studentMonth: studentMonth,
    joinMonthOf: joinMonthOf,
    monthRows: monthRows,
    monthTotals: monthTotals,
    overdueRows: overdueRows,
    billingStart: billingStart,
    overdueByStudent: overdueByStudent,
    duesBefore: duesBefore,
    recentPayments: recentPayments,
    lastMonths: lastMonths,
    CLASS_OPTIONS: CLASS_OPTIONS.slice(),
    BATCH_OPTIONS: BATCH_OPTIONS.slice(),
    classList: classList,
    batchList: batchList,
    getDB: function () { return db; },
    setDB: function (next) { db = next; },
    getUI: function () { return ui; },
    ui: ui
  };
})();
