/* TuitionDesk — reminders, settings, drawer, modals and receipts */
(function () {
  "use strict";

  var T = window.TD;
  var P = window.TDPages;
  var esc = T.esc, icons = T.icons;

  var DEFAULT_TEMPLATE = "Namaste {parent} ji, {student} ki {month} ki tuition fees ₹{amount} pending hai. {note} UPI: {upi} — {centre}";

  function settings() { return T.getDB().settings; }

  function accountEmail() { return window.TDCloud ? TDCloud.email() : ""; }

  function fillTemplate(tpl, vars) {
    return String(tpl).replace(/\{(\w+)\}/g, function (match, key) {
      return vars[key] != null ? vars[key] : "";
    }).replace(/\s+—\s*$/, "").replace(/\s{2,}/g, " ").trim();
  }

  function reminderMessage(student, amount, month, earlier) {
    var s = settings();
    var vars = {
      parent: student.parentName || "Parent",
      student: student.name,
      month: T.monthLabel(month),
      amount: T.money(amount, { plain: true }),
      centre: s.centreName || "",
      upi: s.upiId || "",
      note: s.reminderNote || ""
    };
    var text = fillTemplate(s.reminderTemplate || DEFAULT_TEMPLATE, vars);
    if (earlier > 0) {
      text += " (Isme ₹" + T.money(earlier, { plain: true }) + " pichhle mahino ka bhi shamil hai.)";
    }
    return text;
  }

  function whatsappLink(student, amount, month, earlier) {
    var number = T.waNumber(student.phone);
    var text = encodeURIComponent(reminderMessage(student, amount, month, earlier));
    return "https://wa.me/" + number + "?text=" + text;
  }

  // WhatsApp's own scheme, for the same message, so a phone can hand the
  // message over from this page instead of opening a second one.
  function whatsappAppLink(student, amount, month, earlier) {
    var number = T.waNumber(student.phone);
    var text = encodeURIComponent(reminderMessage(student, amount, month, earlier));
    return "whatsapp://send?phone=" + number + "&text=" + text;
  }

  function hasWhatsAppNumber(student) {
    return !!student && T.digitsOnly(student.phone).length >= 10;
  }

  function touchDevice() {
    try {
      if (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches) return true;
    } catch (err) { /* fall through to the user agent */ }
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  }

  // The one reminder control, used on every page. It is a real link to
  // WhatsApp, so the browser makes the handoff and no script has to open a
  // window: window.open and target="_blank" leave an empty tab behind on iOS,
  // and Back then lands on that blank page instead of TuitionDesk. On a phone
  // the link uses WhatsApp's own scheme in the page that is already open, so
  // nothing is added to history and Back keeps working; on a computer it is a
  // normal wa.me link in a new tab. A student without a 10-digit number keeps
  // the button that asks for one.
  function remindControl(student, amount, month, earlier, opts) {
    var o = opts || {};
    var cls = "btn btn-wa" + (o.small ? " btn-sm" : "");
    var attrs = (o.action ? ' data-action="' + esc(o.action) + '" data-id="' + esc(o.id || student.id) + '"' : ' data-id="' + esc(student.id) + '"') +
      ' data-remind="1" data-month="' + esc(month) + '" data-amount="' + esc(String(amount)) + '"' +
      (o.title ? ' title="' + esc(o.title) + '"' : "") + (o.ariaLabel ? ' aria-label="' + esc(o.ariaLabel) + '"' : "");
    var inner = icons.whatsapp + (o.label ? " " + o.label : "");
    if (!hasWhatsAppNumber(student)) {
      return '<button class="' + cls + '" type="button" data-action="remind-student" data-id="' + esc(student.id) + '"' + attrs + ">" + inner + "</button>";
    }
    if (touchDevice()) {
      return '<a class="' + cls + '" href="' + esc(whatsappAppLink(student, amount, month, earlier)) + '" data-wa-fallback="' + esc(whatsappLink(student, amount, month, earlier)) + '"' + attrs + ">" + inner + "</a>";
    }
    return '<a class="' + cls + '" href="' + esc(whatsappLink(student, amount, month, earlier)) + '" target="_blank" rel="noopener noreferrer"' + attrs + ">" + inner + "</a>";
  }

  /* ---------------- bulk reminder queue ----------------
   * A WhatsApp link opens one chat at a time, so reminding everyone cannot be a
   * single send. It is a queue instead: the first tap opens the first parent's
   * chat, the page remembers which parents have already been opened for the
   * month, and the next tap opens the next one. The queue lives in localStorage
   * so leaving the page, reloading, or coming back later keeps his place.
   *
   * Every link in the queue is D.remindControl, the same control as the rest of
   * the app, so a phone hands WhatsApp off from this page without adding a
   * history entry and Back keeps working.
   */

  var BULK_KEY = "tuitiondesk.bulk.v1";

  function readBulk() {
    try {
      var raw = JSON.parse(window.localStorage.getItem(BULK_KEY) || "null");
      if (raw && typeof raw === "object" && typeof raw.month === "string" && raw.done && typeof raw.done === "object") {
        return { month: raw.month, done: raw.done };
      }
    } catch (err) { /* unreadable: start a fresh queue */ }
    return null;
  }

  function writeBulk(state) {
    try {
      if (!state) window.localStorage.removeItem(BULK_KEY);
      else window.localStorage.setItem(BULK_KEY, JSON.stringify({ month: state.month, done: state.done }));
    } catch (err) { /* private mode: the queue still works for this visit */ }
  }

  // Everything one reminder needs: the amount due and the message parts.
  function dueInfo(row, month, overdueMap) {
    var student = row.student;
    var extra = overdueMap[student.id] ? overdueMap[student.id].amount : 0;
    return {
      row: row, student: student, status: row.status, extra: extra,
      total: row.remaining + extra
    };
  }

  // The queue for a month, rebuilt from the live records every time the page is
  // drawn: a payment recorded in the meantime drops that student out by itself.
  function bulkQueue(month) {
    var overdueMap = {};
    T.overdueByStudent(month).forEach(function (o) { overdueMap[o.student.id] = o; });
    var rows = T.monthRows(month).filter(function (r) { return r.remaining > 0; });
    var state = readBulk();
    var doneMap = state && state.month === month ? state.done : {};
    var items = rows.map(function (r) { return dueInfo(r, month, overdueMap); });
    var withPhone = items.filter(function (i) { return hasWhatsAppNumber(i.student); });
    return {
      month: month,
      started: !!(state && state.month === month),
      items: items,
      withPhone: withPhone,
      sent: withPhone.filter(function (i) { return !!doneMap[i.student.id]; }),
      left: withPhone.filter(function (i) { return !doneMap[i.student.id]; }),
      noPhone: items.filter(function (i) { return !hasWhatsAppNumber(i.student); }),
      unpaid: items.filter(function (i) { return i.status === "unpaid"; }).length,
      partial: items.filter(function (i) { return i.status === "partial"; }).length
    };
  }

  function markBulkSent(month, studentId, sent) {
    var state = readBulk();
    if (!state || state.month !== month) state = { month: month, done: {} };
    if (sent) state.done[studentId] = T.todayISO();
    else delete state.done[studentId];
    writeBulk(state);
  }

  function clearBulk(month) {
    var state = readBulk();
    if (state && state.month === month) writeBulk(null);
  }

  // The card at the top of the Reminders page: the "send all" button before the
  // queue starts, the progress and the next parent after it has.
  function bulkMarkup(bulk, month) {
    if (!bulk.items.length) return "";

    var breakdown = bulk.unpaid + " unpaid" + (bulk.partial ? " · " + bulk.partial + " partial" : "");
    var noPhone = bulk.noPhone.length
      ? '<div class="bulk-note">' + icons.alert + "<span>" + bulk.noPhone.length +
        (bulk.noPhone.length === 1 ? " student has" : " students have") +
        " no 10-digit phone number and " + (bulk.noPhone.length === 1 ? "is" : "are") + " left out: " +
        bulk.noPhone.map(function (i) { return esc(i.student.name); }).join(", ") + "</span></div>"
      : "";

    if (!bulk.started) {
      var first = bulk.withPhone[0];
      return '<article class="card card-pad bulk-card">' +
        '<div class="bulk-head">' +
          '<div class="grow"><div class="card-title">Remind everyone at once</div>' +
            '<div class="card-sub">' + esc(T.monthLabel(month)) + " · " + breakdown + "</div></div>" +
          (first ? remindControl(first.student, first.total, month, first.extra, {
            label: "Send all " + bulk.withPhone.length,
            action: "bulk-send", id: first.student.id
          }) : "") +
        "</div>" +
        (first ? '<p class="bulk-hint">WhatsApp opens one chat at a time, so this walks through all ' + bulk.withPhone.length +
          ": send the message, come back, and the next parent is ready. You can stop and pick it up later.</p>" : "") +
        noPhone +
      "</article>";
    }

    var total = bulk.withPhone.length;
    var sentCount = bulk.sent.length;
    var pct = total ? Math.round((sentCount / total) * 100) : 0;
    var next = bulk.left[0];
    var action = next
      ? remindControl(next.student, next.total, month, next.extra, {
          label: "Send to " + esc(next.student.name),
          action: "bulk-send", id: next.student.id
        }) +
        '<button class="btn" type="button" data-action="copy-reminder" data-id="' + esc(next.student.id) + '" data-month="' + esc(month) + '">' + icons.copy + "Copy message</button>"
      : '<span class="bulk-done">' + icons.check + "All " + total + " sent for " + esc(T.monthLabel(month)) + "</span>";

    var rows = bulk.withPhone.map(function (i) {
      var done = bulk.sent.indexOf(i) !== -1;
      var label = done ? "Mark " + i.student.name + " as not sent" : "Mark " + i.student.name + " as sent";
      return '<li class="bulk-item' + (done ? " done" : "") + '">' +
        '<button class="bulk-tick" type="button" data-action="bulk-toggle" data-id="' + esc(i.student.id) + '" data-sent="' + (done ? "1" : "0") + '" aria-pressed="' + (done ? "true" : "false") + '" aria-label="' + esc(label) + '">' + (done ? icons.check : "") + "</button>" +
        '<div class="bulk-who"><div class="bulk-name">' + esc(i.student.name) + '</div><div class="bulk-sub">' +
          esc(i.student.className) + (i.extra > 0 ? " · includes earlier dues" : "") + "</div></div>" +
        '<div class="bulk-amt">' + T.money(i.total) + '<div class="bulk-sub">' + (i.status === "partial" ? "partial" : "unpaid") + "</div></div>" +
        (done ? "" : remindControl(i.student, i.total, month, i.extra, { small: true, label: "Send", action: "bulk-send", id: i.student.id })) +
      "</li>";
    }).join("");

    return '<article class="card bulk-card">' +
      '<div class="card-head">' +
        '<div><div class="card-title">Reminders in progress</div>' +
        '<div class="card-sub">' + sentCount + " of " + total + " sent · " + bulk.left.length + " left · " + esc(T.monthLabel(month)) + "</div></div>" +
        '<div class="card-tools"><button class="btn btn-sm btn-ghost" type="button" data-action="bulk-reset">Clear</button></div>' +
      "</div>" +
      '<div class="card-pad stack">' +
        '<div class="bulk-progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + sentCount + '"><span style="width:' + pct + '%"></span></div>' +
        '<div class="row">' + action + "</div>" +
        noPhone +
        '<ul class="bulk-list">' + rows + "</ul>" +
      "</div>" +
    "</article>";
  }

  /* ---------------- reminders page ---------------- */

  function viewReminders(state) {
    var month = state.ui.feeMonth;
    var bulk = bulkQueue(month);
    var rows = T.monthRows(month).filter(function (r) { return r.remaining > 0; });
    var overdue = T.overdueByStudent(month);
    var overdueMap = {};
    overdue.forEach(function (o) { overdueMap[o.student.id] = o; });

    var list = rows.length ? rows.map(function (r) {
      var s = r.student;
      var extra = overdueMap[s.id] ? overdueMap[s.id].amount : 0;
      var totalDue = r.remaining + extra;
      var message = reminderMessage(s, totalDue, month, extra);
      return '<article class="card card-pad" style="display:grid;gap:12px">' +
        '<div class="row">' +
          '<div class="avatar">' + esc(T.initials(s.name)) + "</div>" +
          '<div><div class="person-name">' + esc(s.name) + '</div><div class="person-sub">' + esc(joinBits(s.className, s.batch, s.parentName || "Parent")) + "</div></div>" +
          '<div class="right" style="text-align:right"><div style="font-weight:700">' + T.money(totalDue) + "</div>" +
            '<div class="small muted">' + (extra > 0 ? "includes earlier dues" : "this month") + "</div></div>" +
        "</div>" +
        '<div class="small" style="background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:11px 13px;line-height:1.55;color:var(--text-2)">' + esc(message) + "</div>" +
        '<div class="row">' +
          remindControl(s, totalDue, month, extra, { label: "Send on WhatsApp" }) +
          '<button class="btn" type="button" data-action="copy-reminder" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '">' + icons.copy + "Copy message</button>" +
          '<button class="btn" type="button" data-action="share-qr" data-id="' + esc(s.id) + '" title="Share your UPI QR code picture">' + icons.qr + "Send QR</button>" +
          '<button class="btn btn-ghost" type="button" data-action="record-payment" data-id="' + esc(s.id) + '">' + icons.plus + "Record payment</button>" +
        "</div>" +
      "</article>";
    }).join("") : '<div class="empty">' + icons.check + "<strong>Everyone is up to date</strong><p>No pending fees for " + esc(T.monthLabel(month)) + ". Nothing to remind.</p></div>";

    return '<div class="banner info">' + icons.info +
        '<div class="grow">Reminders open WhatsApp with the message already written, in one tap. You choose the contact and press send — TuitionDesk never messages anyone by itself. If a fee has already come in, record it from the row and that parent drops off this list.</div>' +
      "</div>" +
      bulkMarkup(bulk, month) +
      '<div class="section-head"><h2>Pending for ' + esc(T.monthLabel(month)) + "</h2><span class=\"muted\">" + rows.length + " student" + (rows.length === 1 ? "" : "s") + "</span></div>" +
      '<div style="display:grid;gap:12px">' + list + "</div>";
  }

  /* ---------------- settings page ---------------- */

  // The teacher's own UPI QR, kept with the account so it is there on any phone.
  // It is only ever a picture to share; the app never reads a QR and never
  // touches money.
  function qrCard(s) {
    var qr = s.qrCode || "";
    var preview = qr
      ? '<div class="qr-preview"><img src="' + esc(qr) + '" alt="Your UPI QR code" /></div>'
      : '<div class="qr-preview is-empty">' + icons.qr + "<span>No QR code yet</span></div>";
    return '<article class="card">' +
      '<div class="card-head"><div><div class="card-title">UPI QR code</div><div class="card-sub">Sent to parents from Reminders</div></div></div>' +
      '<div class="card-pad stack">' +
        preview +
        '<div class="row">' +
          '<button class="btn' + (qr ? "" : " btn-primary") + '" type="button" data-action="qr-upload">' +
            icons.upload + (qr ? "Replace QR code" : "Upload your QR code") + "</button>" +
          (qr ? '<button class="btn btn-ghost" type="button" data-action="qr-remove">' + icons.trash + "Remove</button>" : "") +
          '<input type="file" id="qr-input" accept="image/png,image/jpeg,image/webp,image/*" class="hide" />' +
        "</div>" +
        '<p class="small muted">A screenshot or photo of your UPI QR (Google Pay, PhonePe, Paytm) works. It is saved with your account, so it is there on any phone you sign in on. WhatsApp cannot take a picture through a text link, so Reminders has a Send QR button that opens your share sheet with this image.</p>' +
      "</div>" +
    "</article>";
  }

  function viewSettings(state) {
    var s = state.db.settings;
    var students = state.db.students.length;
    var activeCount = T.activeStudents().length;
    var archivedCount = T.archivedStudents().length;
    var payments = state.db.payments.length;
    var collected = state.db.payments.reduce(function (sum, p) { return sum + p.amount; }, 0);

    return '<div class="settings-grid">' +
      '<article class="card">' +
        '<div class="card-head"><div><div class="card-title">Teacher &amp; centre</div><div class="card-sub">Used on receipts and reminders</div></div></div>' +
        '<form class="card-pad stack" id="settings-form">' +
          '<div class="form-grid">' +
            '<div class="field"><label for="set-teacher">Your name</label><input class="input" id="set-teacher" name="teacherName" value="' + esc(s.teacherName) + '" /></div>' +
            '<div class="field"><label for="set-centre">Centre name</label><input class="input" id="set-centre" name="centreName" value="' + esc(s.centreName) + '" /></div>' +
            '<div class="field full"><label for="set-upi">UPI ID (shown in reminders &amp; receipts)</label><input class="input" id="set-upi" name="upiId" value="' + esc(s.upiId) + '" placeholder="name@bank" /></div>' +
            '<div class="field full"><label for="set-note">Line added to reminders</label><input class="input" id="set-note" name="reminderNote" value="' + esc(s.reminderNote) + '" placeholder="Please pay before the 10th." /></div>' +
            '<div class="field full"><label for="set-template">Reminder message template</label>' +
              '<textarea class="input" id="set-template" name="reminderTemplate" rows="4">' + esc(s.reminderTemplate || DEFAULT_TEMPLATE) + "</textarea>" +
              '<span class="hint">Placeholders: {parent} {student} {month} {amount} {centre} {upi} {note}</span></div>' +
          "</div>" +
          '<div class="row"><button class="btn btn-primary" type="submit">' + icons.check + "Save details</button>" +
          '<button class="btn btn-ghost" type="button" data-action="reset-template">Reset message</button></div>' +
        "</form>" +
      "</article>" +

      '<div class="stack">' +
        qrCard(s) +
        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Account</div><div class="card-sub">' + esc(accountEmail() || "Signed in") + "</div></div></div>" +
          '<div class="card-pad stack">' +
            '<p class="small muted">Only this account can see your students and payments. Sign in on another phone or laptop with the same email and everything is there.</p>' +
            '<div class="row">' +
              '<button class="btn" type="button" data-action="send-reset-email">Email me a password reset</button>' +
              '<button class="btn" type="button" data-action="sign-out">Sign out</button>' +
            "</div>" +
            '<div class="row">' +
              '<button class="btn btn-ghost" type="button" data-action="privacy">Privacy &amp; terms</button>' +
              '<button class="btn btn-danger" type="button" data-action="delete-account">Delete my account</button>' +
            "</div>" +
          "</div>" +
        "</article>" +

        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Appearance</div><div class="card-sub">Saved to your account</div></div></div>' +
          '<div class="card-pad row">' +
            '<button class="btn' + (s.theme !== "dark" ? " btn-primary" : "") + '" type="button" data-action="theme-light">' + icons.sun + "Light</button>" +
            '<button class="btn' + (s.theme === "dark" ? " btn-primary" : "") + '" type="button" data-action="theme-dark">' + icons.moon + "Dark</button>" +
          "</div>" +
        "</article>" +

        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Data</div><div class="card-sub">' + activeCount + " active" + (archivedCount ? " · " + archivedCount + " archived" : "") + " · " + T.plural(payments, "payment") + " · " + T.money(collected) + " recorded</div></div></div>" +
          '<div class="card-pad stack">' +
            '<div class="row">' +
              '<button class="btn" type="button" data-action="export-students">' + icons.download + "Students CSV</button>" +
              '<button class="btn" type="button" data-action="export-payments">' + icons.download + "Payments CSV</button>" +
            "</div>" +
            '<div class="divider"></div>' +
            '<div class="row">' +
              '<button class="btn" type="button" data-action="backup">' + icons.download + "Download backup</button>" +
              '<button class="btn" type="button" data-action="restore">' + icons.upload + "Restore backup</button>" +
              '<input type="file" id="restore-input" accept="application/json,.json" class="hide" />' +
            "</div>" +
            '<p class="small muted">Backups are a single JSON file. Keep one before you switch laptops or browsers.</p>' +
            '<div class="divider"></div>' +
            '<div class="row">' +
              '<button class="btn" type="button" data-action="load-demo"' + (students ? " disabled" : "") + ">" + icons.refresh + "Load demo data</button>" +
              '<button class="btn btn-danger" type="button" data-action="purge-data"' + (students ? "" : " disabled") + ">" + icons.trash + "Delete all students and payments</button>" +
            "</div>" +
            '<p class="small muted">' + (students
              ? "Deletes all " + T.plural(students, "student") + " and their payments from this account, whether they came from demo data or you typed them in. Settings and your login stay. This cannot be undone."
              : "Fills this account with 22 sample students and six months of fees.") + "</p>" +
          "</div>" +
        "</article>" +
      "</div>" +
    "</div>";
  }

  /* ---------------- drawer ---------------- */

  function drawer(state, studentId) {
    var s = T.getStudent(studentId);
    if (!s) return "";
    var month = state.ui.feeMonth;
    var months = T.lastMonths(month, 8).filter(function (m) { return m >= T.billingStart(); }).reverse();
    var history = months.map(function (m) {
      var row = T.studentMonth(s, m);
      if (!row.joined) return "";
      return '<div class="list-row">' +
        '<div class="grow"><div class="person-name">' + esc(T.monthLabel(m)) + '</div><div class="when">' + (row.payments.length ? row.payments.length + " payment" + (row.payments.length > 1 ? "s" : "") : "No payment recorded") + "</div></div>" +
        '<div style="text-align:right"><div class="amount">' + T.money(row.paid) + "</div>" + P.statusBadge(row.status) + "</div>" +
      "</div>";
    }).join("");

    var all = T.paymentsFor(s.id).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var entries = all.length ? all.map(function (p) {
      if (p.pending) {
        // Shown the moment it is tapped, while the server is still being asked.
        return '<div class="list-row">' +
          '<div class="grow"><div class="person-name">' + T.money(p.amount) + " · " + esc(p.method) + "</div>" +
          '<div class="when">' + esc(T.fmtDate(p.date)) + " · " + esc(T.monthLabel(p.month)) + "</div></div>" +
          '<span class="small muted">Saving…</span>' +
        "</div>";
      }
      return '<div class="list-row">' +
        '<div class="grow"><div class="person-name">' + T.money(p.amount) + " · " + esc(p.method) + "</div>" +
        '<div class="when">' + esc(T.fmtDate(p.date)) + " · " + esc(T.monthLabel(p.month)) + (p.note ? " · " + esc(p.note) : "") + "</div></div>" +
        '<button class="btn btn-sm btn-ghost" type="button" data-action="receipt" data-id="' + esc(s.id) + '" data-month="' + esc(p.month) + '" aria-label="Receipt for ' + esc(T.monthLabel(p.month)) + '" title="Receipt">' + icons.receipt + "</button>" +
        '<button class="btn btn-sm btn-ghost" type="button" data-action="delete-payment" data-id="' + esc(p.id) + '" aria-label="Delete payment">' + icons.trash + "</button>" +
      "</div>";
    }).join("") : '<p class="small muted" style="padding:8px 12px">No payments recorded yet.</p>';

    var total = all.reduce(function (sum, p) { return sum + p.amount; }, 0);
    var current = T.studentMonth(s, month);
    var overdue = T.overdueByStudent(month).find(function (o) { return o.student.id === s.id; });
    var dueNow = current.remaining + (overdue ? overdue.amount : 0);

    // One tap: the amount still due for this month, recorded today by UPI. A
    // smaller or larger amount, cash, or a back-dated entry goes through the
    // full Record payment form behind "Other amount".
    var collect = current.remaining > 0
      ? '<div class="collect">' +
          '<div class="collect-top">' +
            '<div><div class="collect-label">' + esc(T.monthLabel(month)) + " · remaining</div>" +
              '<div class="collect-amount">' + T.money(current.remaining) + "</div></div>" +
            (overdue ? '<div class="collect-extra">+ ' + T.money(overdue.amount) + " from earlier months</div>" : "") +
          "</div>" +
          '<div class="row">' +
            '<button class="btn btn-primary btn-confirm" type="button" data-action="quick-pay" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '">' +
              icons.check + "<span>Confirm " + T.money(current.remaining) + " received</span></button>" +
            '<button class="btn" type="button" data-action="record-payment" data-id="' + esc(s.id) + '">Other amount</button>' +
          "</div>" +
          '<p class="small muted">One tap records ' + T.money(current.remaining) + " for " + esc(T.monthLabel(month)) + " today, by UPI.</p>" +
        "</div>"
      : '<div class="collect is-paid">' +
          '<div class="collect-top"><div><div class="collect-label">' + esc(T.monthLabel(month)) + "</div>" +
            '<div class="collect-amount paid">' + icons.check + " Paid in full</div></div></div>" +
        "</div>";

    return '<div class="drawer-backdrop" data-action="close-drawer"></div>' +
      '<aside class="drawer" role="dialog" aria-modal="true" aria-label="' + esc(s.name) + '">' +
        '<div class="drawer-head">' +
          '<div class="avatar" style="width:44px;height:44px;border-radius:13px;font-size:15px">' + esc(T.initials(s.name)) + "</div>" +
          '<div class="grow"><div style="font-weight:700;font-size:16px">' + esc(s.name) + (s.archived ? ' <span class="badge archived">Archived</span>' : "") + "</div>" +
            '<div class="small muted">' + esc(joinBits(s.className, s.batch, "joined " + T.fmtDate(s.joinDate))) + "</div></div>" +
          '<button class="btn btn-icon btn-ghost" type="button" data-action="close-drawer" aria-label="Close">' + icons.close + "</button>" +
        "</div>" +
        '<div class="drawer-body">' +
          (s.archived ? '<div class="banner info" style="margin-bottom:12px">' + icons.archive + '<div class="grow">Archived: not billed any more. Their past payments and receipts are kept.</div></div>' : "") +
          '<div class="drawer-section"><h4>Contact &amp; fee</h4><dl class="kv">' +
            "<div><dt>Parent</dt><dd>" + esc(s.parentName || "—") + "</dd></div>" +
            "<div><dt>Phone</dt><dd>" + esc(s.phone || "—") + "</dd></div>" +
            "<div><dt>Monthly fee</dt><dd>" + T.money(s.monthlyFee) + "</dd></div>" +
            "<div><dt>Total paid</dt><dd>" + T.money(total) + "</dd></div>" +
            "<div><dt>" + esc(T.monthLabel(month)) + " status</dt><dd>" + P.statusBadge(current.status) + "</dd></div>" +
          "</dl></div>" +
          collect +
          '<div class="row">' +
            (s.archived
              ? '<button class="btn" type="button" data-action="restore-student" data-id="' + esc(s.id) + '">' + icons.refresh + "Restore</button>"
              : (current.remaining > 0
                  ? remindControl(s, dueNow, month, overdue ? overdue.amount : 0, { label: "Remind" })
                  : (current.paid > 0
                      ? '<button class="btn" type="button" data-action="receipt" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '">' + icons.receipt + "Receipt</button>"
                      : "") +
                    '<button class="link-btn" type="button" data-action="record-payment" data-id="' + esc(s.id) + '" title="Money paid ahead for next month">Advance</button>') +
                '<button class="btn" type="button" data-action="archive-student" data-id="' + esc(s.id) + '">' + icons.archive + "Archive</button>") +
            '<button class="btn" type="button" data-action="edit-student" data-id="' + esc(s.id) + '">' + icons.edit + "Edit</button>" +
          "</div>" +
          '<div class="drawer-section"><h4>Last 8 months</h4><div class="list" style="padding:0">' + history + "</div></div>" +
          '<div class="drawer-section"><h4>Payment history (' + all.length + ")</h4><div class=\"list\" style=\"padding:0\">" + entries + "</div></div>" +
        "</div>" +
      "</aside>";
  }

  /* ---------------- modals ---------------- */

  function modalShell(opts) {
    return '<div class="modal-backdrop" data-action="close-modal">' +
      '<div class="modal' + (opts.wide ? " wide" : "") + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '" data-modal="' + esc(opts.kind) + '">' +
        '<div class="modal-head"><div><h3>' + esc(opts.title) + "</h3>" + (opts.sub ? "<p>" + esc(opts.sub) + "</p>" : "") + "</div>" +
          '<button class="btn btn-icon btn-ghost" type="button" data-action="close-modal" aria-label="Close">' + icons.close + "</button></div>" +
        opts.body +
      "</div></div>";
  }

  // The classes and batches the form offers. A student saved with something else
  // (typed before these were dropdowns) keeps their own value as an option, so
  // opening and saving an old record never blanks or rewrites it.
  var CLASS_OPTIONS = ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12"];
  var BATCH_OPTIONS = ["Batch A", "Batch B", "Batch C"];

  function optionList(id, name, current, options, placeholder, required) {
    var value = String(current == null ? "" : current);
    var keepsOwn = value && options.indexOf(value) === -1;
    var html = '<select class="select" id="' + id + '" name="' + name + '"' + (required ? " required" : "") + ">";
    if (placeholder) html += '<option value=""' + (value ? "" : " selected") + ">" + esc(placeholder) + "</option>";
    if (keepsOwn) html += '<option value="' + esc(value) + '" selected>' + esc(value) + "</option>";
    options.forEach(function (opt) {
      html += '<option value="' + esc(opt) + '"' + (opt === value ? " selected" : "") + ">" + esc(opt) + "</option>";
    });
    return html + "</select>";
  }

  function modalStudent(state, studentId) {
    var s = studentId ? T.getStudent(studentId) : null;
    var d = s || { name: "", className: "", batch: "", parentName: "", phone: "", joinDate: T.todayISO(), monthlyFee: "" };
    // The joining month is where billing starts. A student with no date on record
    // opens with the month their fees actually begin, not an empty field.
    var joinValue = d.joinDate || (T.joinMonthOf(d) + "-01");
    var body = '<form id="student-form" data-id="' + esc(s ? s.id : "") + '">' +
      '<div class="modal-body">' +
        '<div class="form-grid">' +
          '<div class="field full"><label for="f-name">Student name *</label><input class="input" id="f-name" name="name" required value="' + esc(d.name) + '" placeholder="e.g. Aarav Sharma" /></div>' +
          '<div class="field"><label for="f-class">Class *</label>' +
            optionList("f-class", "className", d.className, CLASS_OPTIONS, "Select class", true) + "</div>" +
          '<div class="field"><label for="f-batch">Batch</label>' +
            optionList("f-batch", "batch", d.batch, BATCH_OPTIONS, "No batch", false) + "</div>" +
          '<div class="field"><label for="f-parent">Parent name</label><input class="input" id="f-parent" name="parentName" value="' + esc(d.parentName) + '" placeholder="Parent / guardian" /></div>' +
          '<div class="field" id="f-phone-field"><label for="f-phone">Phone (WhatsApp) *</label><input class="input" id="f-phone" name="phone" type="tel" inputmode="numeric" autocomplete="off" maxlength="10" pattern="[6-9][0-9]{9}" required value="' + esc(d.phone) + '" placeholder="10-digit mobile" aria-describedby="f-phone-msg" /><p class="field-msg" id="f-phone-msg" aria-live="polite" hidden></p><p class="field-hint muted small">Required. The WhatsApp reminder and receipt go to this number.</p></div>' +
          '<div class="field"><label for="f-join">Joining date</label><input class="input" id="f-join" name="joinDate" type="date" value="' + esc(joinValue) + '" /><p class="field-msg muted small">Fees, dues and history start from this month. Nothing is billed before it.</p></div>' +
          '<div class="field"><label for="f-fee">Monthly fee (₹) *</label><input class="input" id="f-fee" name="monthlyFee" type="text" inputmode="numeric" autocomplete="off" maxlength="7" pattern="[0-9]*" required value="' + esc(d.monthlyFee) + '" placeholder="2500" /></div>' +
        "</div>" +
      "</div>" +
      '<div class="modal-foot">' +
        '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button>' +
        '<button class="btn btn-primary" type="submit">' + icons.check + (s ? "Save changes" : "Add student") + "</button>" +
      "</div>" +
    "</form>";
    return modalShell({ kind: "student", title: s ? "Edit student" : "Add student", sub: s ? s.name : "New admission details", body: body });
  }

  function modalPayment(state, studentId, month, preset) {
    var s = T.getStudent(studentId);
    if (!s) return "";
    var row = T.studentMonth(s, month);
    // Handed back after a failed save, so the teacher does not retype anything.
    var pre = preset || {};
    var body = '<form id="payment-form" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '">' +
      '<div class="modal-body">' +
        '<div class="row" style="justify-content:space-between;background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:12px 14px">' +
          '<div><div class="person-name">' + esc(s.name) + '</div><div class="small muted">' + esc(T.monthLabel(month)) + " · fee " + T.money(row.fee) + "</div></div>" +
          '<div style="text-align:right"><div class="small muted">Already paid</div><div style="font-weight:700">' + T.money(row.paid) + "</div></div>" +
          '<div style="text-align:right"><div class="small muted">Remaining</div><div style="font-weight:700;color:var(--unpaid)">' + T.money(row.remaining) + "</div></div>" +
        "</div>" +
        '<div class="form-grid">' +
          '<div class="field"><label for="p-amount">Amount received (₹) *</label><input class="input" id="p-amount" name="amount" type="number" min="1" step="1" required value="' + (pre.amount !== undefined ? esc(pre.amount) : (row.remaining || "")) + '" /></div>' +
          '<div class="field"><label for="p-method">Method</label><select class="select" id="p-method" name="method">' +
            ["UPI", "Cash", "Bank Transfer", "Card", "Cheque"].map(function (m) { return "<option" + (pre.method === m ? " selected" : "") + ">" + m + "</option>"; }).join("") +
          "</select></div>" +
        "</div>" +
        '<details class="more-options">' +
          '<summary>More options</summary>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="p-date">Payment date</label><input class="input" id="p-date" name="date" type="date" value="' + (pre.date ? esc(pre.date) : T.todayISO()) + '" /></div>' +
            '<div class="field"><label for="p-note">Note (optional)</label><input class="input" id="p-note" name="note" placeholder="e.g. paid by father" value="' + esc(pre.note || "") + '" /></div>' +
          "</div>" +
        "</details>" +
        '<div class="row">' +
          '<button class="btn btn-sm" type="button" data-action="fill-full" data-amount="' + row.remaining + '">Full remaining</button>' +
          '<button class="btn btn-sm" type="button" data-action="fill-half" data-amount="' + Math.round(row.remaining / 2) + '">Half</button>' +
          (row.status !== "unpaid" ? '<span class="small muted">This will be added to the existing ' + T.money(row.paid) + ".</span>" : "") +
        "</div>" +
        (row.remaining <= 0 ? '<div class="banner info">' + icons.info + '<div class="grow">This month is already fully paid. Adding more will record an advance.</div></div>' : "") +
      "</div>" +
      '<div class="modal-foot">' +
        '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button>' +
        '<button class="btn btn-primary" type="submit">' + icons.check + "Save payment</button>" +
      "</div>" +
    "</form>";
    return modalShell({ kind: "payment", title: "Record payment", sub: s.name + " · " + T.monthLabel(month), body: body });
  }

  // Joins the parts of a "Class · batch · parent" line without leaving a
  // dangling separator when a field is empty.
  function joinBits() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v === null || v === undefined) continue;
      v = String(v).trim();
      if (v) out.push(v);
    }
    return out.join(" · ");
  }

  function receiptMarkup(student, month, forDownload) {
    var row = T.studentMonth(student, month);
    var s = settings();
    var last = row.payments[row.payments.length - 1];
    var no = "TD-" + String(month).replace("-", "") + "-" + String(student.id).replace(/\D/g, "").slice(-3);
    var lines = row.payments.map(function (p) {
      return '<div class="receipt-row"><span>' + esc(T.fmtDate(p.date)) + " · " + esc(p.method) + (p.note ? " · " + esc(p.note) : "") + "</span><strong>" + T.money(p.amount) + "</strong></div>";
    }).join("");
    return '<div class="receipt">' +
      '<div class="receipt-head"><div><div class="receipt-title">' + esc(s.centreName || s.teacherName || "Fee receipt") + "</div>" +
        '<div class="receipt-muted">Fee receipt · ' + esc(no) + "</div></div>" +
        '<div style="text-align:right"><div class="receipt-muted">Date</div><div style="font-weight:650">' + esc(T.fmtDate(last ? last.date : T.todayISO())) + "</div></div></div>" +
      '<div class="receipt-rows">' +
        '<div class="receipt-row"><span>Student</span><strong>' + esc(student.name) + "</strong></div>" +
        '<div class="receipt-row"><span>Class / batch</span><strong>' + esc(joinBits(student.className, student.batch) || "—") + "</strong></div>" +
        '<div class="receipt-row"><span>Parent</span><strong>' + esc(student.parentName || "—") + "</strong></div>" +
        '<div class="receipt-row"><span>Fee month</span><strong>' + esc(T.monthLabel(month)) + "</strong></div>" +
        '<div class="receipt-row"><span>Monthly fee</span><strong>' + T.money(row.fee) + "</strong></div>" +
      "</div>" +
      '<div class="receipt-rows" style="border-top:1px dashed #d1d5db;padding-top:12px">' + lines + "</div>" +
      '<div class="receipt-row receipt-total"><span>Total received</span><strong>' + T.money(row.paid) + "</strong></div>" +
      (row.remaining > 0 ? '<div class="receipt-row" style="margin-top:6px"><span>Balance due</span><strong>' + T.money(row.remaining) + "</strong></div>" : "") +
      '<div class="receipt-foot"><div class="receipt-muted">' + (s.upiId ? "UPI: " + esc(s.upiId) + "<br/>" : "") + "Thank you for your payment.</div>" +
        (s.teacherName ? '<div class="sign-line">' + esc(s.teacherName) + "</div>" : "") + "</div>" +
    "</div>";
  }

  function modalReceipt(state, studentId, month) {
    var s = T.getStudent(studentId);
    if (!s) return "";
    var row = T.studentMonth(s, month);
    if (!row.paid) {
      return modalShell({ kind: "receipt", title: "No receipt yet", sub: s.name + " · " + T.monthLabel(month), body: '<div class="modal-body"><div class="banner info">' + icons.info + '<div class="grow">No payment has been recorded for this month yet, so there is nothing to receipt.</div></div></div><div class="modal-foot"><button class="btn" type="button" data-action="close-modal">Close</button></div>' });
    }
    var body = '<div class="modal-body">' + receiptMarkup(s, month) + "</div>" +
      '<div class="modal-foot">' +
        '<button class="btn btn-ghost" type="button" data-action="close-modal">Close</button>' +
        '<button class="btn" type="button" data-action="download-receipt" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '">' + icons.download + "Download</button>" +
        '<button class="btn btn-primary" type="button" data-action="print-receipt">' + icons.print + "Print / Save PDF</button>" +
      "</div>";
    return modalShell({ kind: "receipt", title: "Fee receipt", sub: s.name + " · " + T.monthLabel(month), body: body });
  }

  function modalQrMissing() {
    return modalShell({
      kind: "qr-missing", title: "No QR code yet", sub: "Add it once, in Settings",
      body: '<div class="modal-body"><p style="font-size:14px;line-height:1.6">Upload a picture of your UPI QR code in Settings and this button will share it with parents. Until then there is no image to send.</p></div>' +
        '<div class="modal-foot">' +
          '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button>' +
          '<button class="btn btn-primary" type="button" data-action="open-settings">' + icons.settings + "Open Settings</button>" +
        "</div>"
    });
  }

  function modalQrPreview(state, studentId) {
    var s = settings();
    var student = studentId ? T.getStudent(studentId) : null;
    var sub = student ? (student.parentName || student.name) + " · " + student.name : "Your UPI QR code";
    return modalShell({
      kind: "qr-preview", title: "Send QR code", sub: sub,
      body: '<div class="modal-body stack">' +
        '<div class="qr-preview big"><img src="' + esc(s.qrCode || "") + '" alt="Your UPI QR code" /></div>' +
        '<p class="small muted">This browser cannot open a share sheet with an image. Download the picture and attach it in WhatsApp yourself: WhatsApp does not carry a picture with a text link.</p>' +
        (s.upiId ? '<p class="small muted">UPI ID: <strong>' + esc(s.upiId) + "</strong></p>" : "") +
      "</div>" +
      '<div class="modal-foot">' +
        '<button class="btn btn-ghost" type="button" data-action="close-modal">Close</button>' +
        '<button class="btn btn-primary" type="button" data-action="download-qr">' + icons.download + "Download QR</button>" +
      "</div>"
    });
  }

  function modalConfirm(opts) {
    var body = '<div class="modal-body"><p style="font-size:14px;line-height:1.6">' + esc(opts.message) + "</p></div>" +
      '<div class="modal-foot">' +
        '<button class="btn btn-ghost" type="button" data-action="' + esc(opts.cancelAction || "close-modal") + '"' +
          (opts.id ? ' data-id="' + esc(opts.id) + '"' : "") + (opts.month ? ' data-month="' + esc(opts.month) + '"' : "") + ">" +
          esc(opts.cancelLabel || "Cancel") + "</button>" +
        '<button class="btn ' + (opts.danger ? "btn-danger" : "btn-primary") + '" type="button" data-action="confirm-' + esc(opts.kind) + '"' +
          (opts.id ? ' data-id="' + esc(opts.id) + '"' : "") + (opts.month ? ' data-month="' + esc(opts.month) + '"' : "") + ">" +
          esc(opts.confirmLabel || "Confirm") + "</button>" +
      "</div>";
    return modalShell({ kind: "confirm", title: opts.title, sub: opts.sub, body: body });
  }

  function standaloneReceiptHTML(student, month) {
    var s = settings();
    var inner = receiptMarkup(student, month, true)
      .replace(/var\(--[^)]+\)/g, "#111827");
    return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"/>" +
      '<meta name="viewport" content="width=device-width, initial-scale=1"/>' +
      "<title>Receipt — " + esc(student.name) + " — " + esc(T.monthLabel(month)) + "</title>" +
      "<style>body{margin:0;padding:28px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827}" +
      ".sheet{max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:26px;box-shadow:0 10px 30px rgba(0,0,0,.08)}" +
      ".receipt-head{display:flex;justify-content:space-between;gap:14px;padding-bottom:12px;border-bottom:2px solid #111827}" +
      ".receipt-title{font-size:17px;font-weight:750}.receipt-muted{color:#6b7280;font-size:12px}" +
      ".receipt-rows{display:grid;gap:8px;margin:14px 0}" +
      ".receipt-row{display:flex;justify-content:space-between;gap:12px;font-size:13px}" +
      ".receipt-row span:first-child{color:#6b7280}.receipt-total{border-top:1px dashed #d1d5db;padding-top:10px;font-size:15px}" +
      ".receipt-foot{margin-top:16px;padding-top:12px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:flex-end}" +
      ".sign-line{width:150px;border-top:1px solid #9ca3af;padding-top:5px;font-size:11.5px;color:#6b7280;text-align:center}" +
      ".print{position:fixed;top:16px;right:16px;padding:9px 14px;border-radius:10px;border:1px solid #d1d5db;background:#111827;color:#fff;font-weight:600;cursor:pointer}" +
      "@media print{.print{display:none}body{background:#fff;padding:0}.sheet{box-shadow:none;padding:0}}</style></head><body>" +
      '<button class="print" onclick="window.print()">Print / Save PDF</button>' +
      '<div class="sheet">' + inner + "</div></body></html>";
  }


  /* ---------------- privacy & terms ---------------- */

  function privacySection(title, body) {
    return '<section class="privacy-block"><h4>' + esc(title) + "</h4>" + body + "</section>";
  }

  function privacyMarkup() {
    return '<div class="privacy">' +
      privacySection("What is stored", "<p>Your email address and a password (stored as a hash, never readable). Whatever you type in Settings: your name, centre name, UPI ID and reminder line.</p>" +
        "<p>For each student: name, class, batch, parent name, phone, joining date and monthly fee. For each payment: fee month, amount, date, method and note.</p>") +
      privacySection("Where it lives", "<p>In a Postgres database run by Supabase, in the Asia-Pacific region. The app itself is a static page; it holds no data of its own.</p>" +
        "<p>Your browser keeps a sign-in token so you stay logged in. Signing out removes it from this device.</p>") +
      privacySection("Who can see it", "<p>Only your account. Every row is tied to your account ID, and the database refuses any read or write from a different account, even if someone had the app's public key.</p>" +
        "<p>The person who runs this app can reach the database as an administrator for support and maintenance. They do not read teacher records unless you ask them to.</p>") +
      privacySection("What is not done", "<p>No analytics, no advertising, no selling or sharing data with anyone. The app does not collect fees, does not move money and does not send messages: the WhatsApp button only opens WhatsApp on your own phone with the text ready.</p>") +
      privacySection("Getting your data out", "<p>Settings has Students CSV, Payments CSV and a full JSON backup. Take one whenever you like; it is your data.</p>") +
      privacySection("Deleting it", "<p>A student who has stopped coming does not need deleting: use the archive button on the Students page. They drop out of this month's expected fees and out of pending, their past payments and receipts stay, and you can restore them later.</p>" +
        "<p>Delete a single student and their payment history with the bin icon on the Students page, or switch on Show archived to restore someone first.</p>" +
        "<p>To remove everything, including the login itself, use <strong>Delete my account</strong> in Settings. That is immediate and cannot be undone.</p>") +
      privacySection("Terms in one breath", "<p>TuitionDesk is a record-keeping tool. It shows what you enter and nothing more, so keep your own backups. It comes as is, without warranty, and fees, refunds and reminders are between you and the families you teach.</p>") +
      '<p class="small muted">Questions about your data? Ask the person who set up your account.</p>' +
    "</div>";
  }

  // Markup only: the app renders it through its own modal state, so the page
  // behind it is locked and closed the same way as every other dialog.
  function modalPrivacy() {
    return modalShell({
      kind: "privacy", title: "Privacy & terms", sub: "Plain language, no fine print", wide: true,
      body: '<div class="modal-body">' + privacyMarkup() + "</div>" +
        '<div class="modal-foot"><button class="btn btn-primary" type="button" data-action="close-modal">Close</button></div>'
    });
  }

  window.TDDetail = {
    DEFAULT_TEMPLATE: DEFAULT_TEMPLATE,
    reminderMessage: reminderMessage,
    whatsappLink: whatsappLink,
    whatsappAppLink: whatsappAppLink,
    remindControl: remindControl,
    bulkQueue: bulkQueue,
    markBulkSent: markBulkSent,
    clearBulk: clearBulk,
    viewReminders: viewReminders,
    viewSettings: viewSettings,
    drawer: drawer,
    modalStudent: modalStudent,
    modalPayment: modalPayment,
    modalReceipt: modalReceipt,
    modalConfirm: modalConfirm,
    modalQrMissing: modalQrMissing,
    modalQrPreview: modalQrPreview,
    qrCard: qrCard,
    receiptMarkup: receiptMarkup,
    standaloneReceiptHTML: standaloneReceiptHTML,
    settings: settings,
    modalPrivacy: modalPrivacy,
    privacyMarkup: privacyMarkup
  };
})();
