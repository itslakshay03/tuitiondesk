/* TuitionDesk — students and fees pages */
(function () {
  "use strict";

  var T = window.TD;
  var V = window.TDViews;
  var esc = T.esc, icons = T.icons;

  function statusBadge(status) {
    var label = status === "paid" ? "Paid" : status === "partial" ? "Partial" : "Unpaid";
    return '<span class="badge ' + status + '">' + label + "</span>";
  }

  // "Nov" for a month in the same year as the one on screen, "Nov 25" when it
  // is an older year. Short enough to sit beside a fee.
  function monthChipLabel(month, refMonth) {
    if (!T.isMonthKey(month)) return "Earlier";
    var parts = String(month).split("-");
    var name = (T.MONTH_NAMES[Number(parts[1]) - 1] || "").slice(0, 3);
    return String(month).slice(0, 4) === String(refMonth).slice(0, 4) ? name : name + " " + parts[0].slice(2);
  }

  // Dues from earlier months, for one student, as month-labelled chips. They are
  // deliberately outside the month's own figures: a November fee is a November
  // fee, but the teacher still sees who owes it while working in December.
  function duesChips(dues, refMonth, limit) {
    if (!dues.length) return "";
    var shown = dues.slice(0, limit || 3);
    var chips = shown.map(function (d) {
      return '<span class="due-chip">' + esc(monthChipLabel(d.month, refMonth)) + " · " + T.money(d.amount) + " due</span>";
    }).join("");
    if (dues.length > shown.length) {
      chips += '<span class="due-chip more">+' + (dues.length - shown.length) + " more</span>";
    }
    return '<div class="due-chips">' + chips + "</div>";
  }

  function duesTotal(dues) {
    return dues.reduce(function (sum, d) { return sum + d.amount; }, 0);
  }

  function statusOptions(current) {
    var opts = [["", "All statuses"], ["paid", "Paid"], ["partial", "Partial"], ["unpaid", "Unpaid"]];
    return opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (current === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
    }).join("");
  }

  function classOptions(current, withAll) {
    return (withAll ? '<option value="">All classes</option>' : "") + T.classList().map(function (c) {
      return '<option value="' + esc(c) + '"' + (current === c ? " selected" : "") + ">" + esc(c) + "</option>";
    }).join("");
  }

  function batchOptions(current, withAll) {
    return (withAll ? '<option value="">All batches</option>' : "") + T.batchList().map(function (b) {
      return '<option value="' + esc(b) + '"' + (current === b ? " selected" : "") + ">" + esc(b) + "</option>";
    }).join("");
  }

  function filteredStudents(state) {
    var q = state.ui.search.trim().toLowerCase();
    var month = state.ui.feeMonth;
    var list = state.db.students.filter(function (s) {
      if (s.archived && !state.ui.showArchived) return false;
      if (q) {
        var hay = (s.name + " " + s.parentName + " " + s.phone + " " + s.className + " " + s.batch).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      if (state.ui.classFilter && s.className !== state.ui.classFilter) return false;
      if (state.ui.batchFilter && s.batch !== state.ui.batchFilter) return false;
      if (state.ui.statusFilter) {
        var row = T.studentMonth(s, month);
        if (row.status !== state.ui.statusFilter) return false;
      }
      return true;
    });
    return list.sort(function (a, b) {
      if (!!a.archived !== !!b.archived) return a.archived ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }

  function studentsTable(state) {
    var list = filteredStudents(state);
    var month = state.ui.feeMonth;
    if (!list.length) {
      var hidden = T.archivedStudents().length;
      var note = (!state.ui.showArchived && hidden)
        ? "<p>" + hidden + " archived student" + (hidden === 1 ? " is" : "s are") + " hidden. Use Show archived to see them." + "</p>"
        : "<p>Try clearing the search or filters, or add a new student.</p>";
      return '<div class="empty">' + icons.students + "<strong>No students match</strong>" +
        note +
        '<button class="btn btn-primary" type="button" data-action="add-student">' + icons.plus + "Add student</button></div>";
    }
    var rows = list.map(function (s) {
      var row = T.studentMonth(s, month);
      var archived = !!s.archived;
      var dues = T.duesBefore(s, month);
      var dueLine = dues.length
        ? '<div class="due-line">' + T.money(duesTotal(dues)) + " due · " +
            dues.slice(0, 3).map(function (d) { return esc(monthChipLabel(d.month, month)); }).join(", ") +
            (dues.length > 3 ? " +" + (dues.length - 3) + " more" : "") + "</div>"
        : "";
      return '<tr' + (archived ? ' class="is-archived"' : "") + ">" +
        '<td class="cell-person"><div class="person"><div class="avatar">' + esc(T.initials(s.name)) + "</div>" +
          '<div><div class="person-name">' + esc(s.name) + (archived ? ' <span class="badge archived">Archived</span>' : "") + '</div><div class="person-sub">' + esc(s.parentName || "—") + "</div></div></div></td>" +
        '<td data-label="Class"><span class="badge neutral">' + esc(s.className) + "</span> <span class=\"muted small\">" + esc(s.batch) + "</span></td>" +
        '<td data-label="Phone" class="hide-sm hide-md"><span class="mono">' + esc(s.phone || "—") + "</span></td>" +
        '<td data-label="Fee" class="num">' + T.money(s.monthlyFee) + "</td>" +
        '<td data-label="Status">' + (archived ? '<span class="muted small">Not billed</span>' : statusBadge(row.status) + dueLine) + "</td>" +
        '<td class="actions">' +
          '<button class="btn btn-sm" type="button" data-action="student-history" data-id="' + esc(s.id) + '">' + icons.history + "<span>History</span></button>" +
          (archived
            ? '<button class="btn btn-sm" type="button" data-action="restore-student" data-id="' + esc(s.id) + '" title="Bring back into the active list">' + icons.refresh + "<span>Restore</span></button>"
            : '<button class="btn btn-sm" type="button" data-action="edit-student" data-id="' + esc(s.id) + '">' + icons.edit + "<span>Edit</span></button>" +
              '<button class="btn btn-sm" type="button" data-action="archive-student" data-id="' + esc(s.id) + '" aria-label="Archive ' + esc(s.name) + '" title="Archive: student has left, history stays">' + icons.archive + "</button>") +
          '<button class="btn btn-sm btn-danger" type="button" data-action="delete-student" data-id="' + esc(s.id) + '" aria-label="Delete ' + esc(s.name) + '">' + icons.trash + "</button>" +
        "</td>" +
      "</tr>";
    }).join("");

    return '<div class="table-wrap"><table class="tbl"><thead><tr>' +
      "<th>Student</th><th>Class / batch</th><th>Phone</th><th style=\"text-align:right\">Monthly fee</th><th>Status</th><th></th>" +
      "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  function viewStudents(state) {
    var archivedCount = T.archivedStudents().length;
    var total = state.ui.showArchived ? state.db.students.length : T.activeStudents().length;
    var shown = filteredStudents(state).length;
    var toggleLabel = state.ui.showArchived ? "Hide archived" : "Show archived";
    return '<article class="card">' +
      '<div class="toolbar">' +
        '<div class="search">' + icons.search +
          '<input class="input" id="student-search" type="search" placeholder="Search name or phone" value="' + esc(state.ui.search) + '" aria-label="Search students" />' +
        "</div>" +
        '<div class="filter-group">' +
          '<select class="select" data-filter="class" aria-label="Filter by class">' + classOptions(state.ui.classFilter, true) + "</select>" +
          '<select class="select" data-filter="batch" aria-label="Filter by batch">' + batchOptions(state.ui.batchFilter, true) + "</select>" +
          '<select class="select" data-filter="status" aria-label="Filter by payment status">' + statusOptions(state.ui.statusFilter) + "</select>" +
          '<button class="btn btn-sm btn-ghost" type="button" data-action="clear-filters">Clear</button>' +
        "</div>" +
        '<div class="spacer"></div>' +
        '<div class="row" style="justify-content:flex-end;gap:8px">' +
          '<span class="chip" id="students-count">' + shown + " of " + T.plural(total, "student") + "</span>" +
          '<button class="btn btn-sm' + (state.ui.showArchived ? " btn-primary" : "") + '" type="button" data-action="toggle-archived" aria-pressed="' + (state.ui.showArchived ? "true" : "false") + '">' +
            icons.archive + toggleLabel + (archivedCount ? " (" + archivedCount + ")" : "") + "</button>" +
          '<button class="btn btn-primary" type="button" data-action="add-student">' + icons.plus + "Add student</button>" +
        "</div>" +
      "</div>" +
      '<div id="students-table">' + studentsTable(state) + "</div>" +
    "</article>";
  }

  /* ---------------- fees ---------------- */

  function monthPicker(state) {
    var month = T.normaliseMonth(state.ui.feeMonth);
    var parts = month.split("-");
    var nowYear = new Date().getFullYear();
    var nowMonth = new Date().getMonth() + 1;
    // Years run from the oldest year on record (five back if there is nothing
    // that old) up to this year. Nothing ahead of today is ever offered.
    var firstYear = nowYear - 5;
    var data = state.db || {};
    (data.students || []).forEach(function (s) {
      var y = Number(String(s.joinDate || "").slice(0, 4));
      if (y && y < firstYear) firstYear = y;
    });
    (data.payments || []).forEach(function (p) {
      var y = Number(String(p.month || "").slice(0, 4));
      if (y && y < firstYear) firstYear = y;
    });
    var years = [];
    for (var y = firstYear; y <= nowYear; y++) years.push(y);
    // In the current year the month list stops at this month.
    var lastMonth = Number(parts[0]) === nowYear ? nowMonth : 12;
    var monthOpts = T.MONTH_NAMES.map(function (name, i) {
      var value = parts[0] + "-" + String(i + 1).padStart(2, "0");
      return { value: value, name: name, n: i + 1 };
    }).filter(function (m) {
      return m.n <= lastMonth || m.n === Number(parts[1]);
    }).map(function (m) {
      return '<option value="' + m.value + '"' + (Number(parts[1]) === m.n ? " selected" : "") + ">" + m.name + "</option>";
    }).join("");
    var yearOpts = years.map(function (y) {
      return '<option value="' + y + '"' + (Number(parts[0]) === y ? " selected" : "") + ">" + y + "</option>";
    }).join("");

    return '<div class="month-nav">' +
      '<button class="btn btn-icon" type="button" data-action="month-prev" aria-label="Previous month">' + icons.chevronLeft + "</button>" +
      '<div class="month-selects">' +
        '<select class="select" data-month-pick="month" aria-label="Select month">' + monthOpts + "</select>" +
        '<select class="select" data-month-pick="year" aria-label="Select year">' + yearOpts + "</select>" +
      "</div>" +
      '<button class="btn btn-icon" type="button" data-action="month-next" aria-label="Next month">' + icons.chevronRight + "</button>" +
      '<button class="btn btn-sm btn-ghost" type="button" data-action="month-today">This month</button>' +
    "</div>";
  }

  // Joins the parts of a "Class · batch" line without leaving a dangling
  // separator when a field is empty.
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

  function feesTable(state) {
    var month = state.ui.feeMonth;
    var rows = T.monthRows(month);
    if (!rows.length) {
      return '<div class="empty">' + icons.fees + "<strong>No students billed yet</strong><p>Add students to start tracking fees for this month.</p></div>";
    }
    var body = rows.map(function (r) {
      var s = r.student;
      var method = r.lastPayment ? r.lastPayment.method : "—";
      var dues = T.duesBefore(s, month);
      var earlier = duesTotal(dues);
      return "<tr>" +
        '<td class="cell-person"><div class="person"><div class="avatar">' + esc(T.initials(s.name)) + "</div>" +
          '<div><div class="person-name">' + esc(s.name) + '</div><div class="person-sub">' + esc(joinBits(s.className, s.batch)) +
          "</div>" + duesChips(dues, month, 3) + "</div></div></td>" +
        '<td data-label="Fee" class="num">' + T.money(r.fee) + "</td>" +
        '<td data-label="Paid" class="num">' + T.money(r.paid) + "</td>" +
        '<td data-label="Remaining" class="num">' + (r.remaining ? '<span style="color:var(--unpaid);font-weight:650">' + T.money(r.remaining) + "</span>" : T.money(0)) + "</td>" +
        '<td data-label="Status">' + statusBadge(r.status) + "</td>" +
        '<td data-label="Method" class="hide-sm hide-md"><span class="muted small">' + esc(method) + "</span></td>" +
        '<td class="actions">' +
          (r.remaining > 0
            ? '<button class="btn btn-sm btn-primary btn-label" type="button" data-action="quick-pay" data-id="' + esc(s.id) + '" data-month="' + esc(month) + '" title="Record ' + T.money(r.remaining) + ' received today by UPI">' +
                icons.check + "<span>" + T.money(r.remaining) + " received</span></button>" +
              '<button class="btn btn-sm btn-label" type="button" data-action="record-payment" data-id="' + esc(s.id) + '" title="Different amount, another method, or an earlier date">' +
                "<span>Other amount</span></button>"
            : // Nothing is due for this month: there is nothing to record, so no
              // payment form. The receipt is the useful action, and "Advance" is
              // there for the rare parent who has paid ahead.
              (r.paid > 0
                ? '<button class="btn btn-sm btn-primary" type="button" data-action="receipt" data-id="' + esc(s.id) + '">' + icons.receipt + "<span>Receipt</span></button>"
                : "") +
              '<button class="link-btn" type="button" data-action="record-payment" data-id="' + esc(s.id) + '" title="Money paid ahead for next month">Advance</button>') +
          (r.paid > 0 && r.remaining > 0
            ? '<button class="btn btn-sm" type="button" data-action="receipt" data-id="' + esc(s.id) + '">' + icons.receipt + "<span>Receipt</span></button>"
            : "") +
          (r.remaining > 0
            ? window.TDDetail.remindControl(s, r.remaining + earlier, month, earlier, { small: true, ariaLabel: "WhatsApp reminder" })
            : "") +
        "</td>" +
      "</tr>";
    }).join("");

    return '<div class="table-wrap"><table class="tbl"><thead><tr>' +
      "<th>Student</th><th style=\"text-align:right\">Fee</th><th style=\"text-align:right\">Paid</th><th style=\"text-align:right\">Remaining</th><th>Status</th><th>Method</th><th></th>" +
      "</tr></thead><tbody>" + body + "</tbody></table></div>";
  }

  function viewFees(state) {
    var month = state.ui.feeMonth;
    var t = T.monthTotals(month);
    var overdue = T.overdueByStudent(month);
    var overdueAmount = overdue.reduce(function (s, o) { return s + o.amount; }, 0);

    var banner = overdue.length
      ? '<div class="banner">' + icons.alert +
          '<div class="grow"><strong>' + overdue.length + " student" + (overdue.length > 1 ? "s have" : " has") + " overdue fees</strong> totalling " +
          T.money(overdueAmount) + " from earlier months. " +
          '<button class="btn btn-sm btn-wa" type="button" data-nav="reminders" style="margin-left:6px">' + icons.whatsapp + "Send reminders</button></div>" +
        "</div>"
      : "";

    return banner +
      '<article class="card">' +
        '<div class="toolbar">' +
          monthPicker(state) +
          '<div class="spacer"></div>' +
          '<span class="chip paid">Collected <b>' + T.money(t.collected) + "</b></span>" +
          '<span class="chip partial">Pending <b>' + T.money(t.pending) + "</b></span>" +
          '<span class="chip">Expected <b>' + T.money(t.expected) + "</b></span>" +
          '<span class="chip unpaid">' + t.unpaid + " fully unpaid" + (t.partial ? " · " + t.partial + " part paid" : "") + "</span>" +
        "</div>" +
        '<div id="fees-table">' + feesTable(state) + "</div>" +
      "</article>";
  }

  window.TDPages = {
    statusBadge: statusBadge,
    classOptions: classOptions,
    batchOptions: batchOptions,
    viewStudents: viewStudents,
    studentsTable: studentsTable,
    viewFees: viewFees,
    feesTable: feesTable,
    monthPicker: monthPicker
  };
})();
