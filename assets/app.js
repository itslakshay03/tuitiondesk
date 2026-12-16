/* TuitionDesk — app: routing, actions and wiring */
(function () {
  "use strict";

  var T = window.TD;
  var V = window.TDViews;
  var P = window.TDPages;
  var D = window.TDDetail;

  var appEl = document.getElementById("app");
  var modalRoot = document.getElementById("modal-root");
  var drawerRoot = document.getElementById("drawer-root");
  var toastStack = document.getElementById("toast-stack");

  var ui = T.ui;
  var routes = ["dashboard", "students", "fees", "reminders", "settings"];

  function db() { return T.getDB(); }
  function persist() { T.save(db()); }

  /* ---------------- toasts ---------------- */

  function toast(message, kind) {
    var type = kind || "ok";
    var icon = type === "err" ? T.icons.alert : type === "info" ? T.icons.info : T.icons.check;
    var el = document.createElement("div");
    el.className = "toast " + type;
    el.innerHTML = icon + "<div>" + T.esc(message) + "</div>";
    toastStack.appendChild(el);
    setTimeout(function () {
      el.classList.add("leaving");
      setTimeout(function () { el.remove(); }, 220);
    }, 3400);
  }

  /* ---------------- rendering ---------------- */

  function contentFor(route) {
    var s = { db: db(), ui: ui };
    if (route === "students") return P.viewStudents(s);
    if (route === "fees") return P.viewFees(s);
    if (route === "reminders") return D.viewReminders(s);
    if (route === "settings") return D.viewSettings(s);
    return V.viewDashboard(s);
  }

  function render() {
    var s = { db: db(), ui: ui };
    appEl.innerHTML = V.shell(s, contentFor(ui.route));
    document.body.classList.toggle("nav-open", !!ui.navOpen);
    renderModal();
    renderDrawer();
  }

  function renderModal() {
    if (!ui.modal) { modalRoot.innerHTML = ""; return; }
    var html = "";
    if (ui.modal.type === "student") html = D.modalStudent({ db: db(), ui: ui }, ui.modal.id);
    else if (ui.modal.type === "payment") html = D.modalPayment({ db: db(), ui: ui }, ui.modal.id, ui.modal.month || ui.feeMonth);
    else if (ui.modal.type === "receipt") html = D.modalReceipt({ db: db(), ui: ui }, ui.modal.id, ui.modal.month || ui.feeMonth);
    else if (ui.modal.type === "confirm") html = D.modalConfirm(ui.modal);
    modalRoot.innerHTML = html;
    var focusEl = modalRoot.querySelector("input, select, textarea");
    if (focusEl && window.matchMedia("(min-width: 721px)").matches) {
      setTimeout(function () { try { focusEl.focus(); } catch (e) {} }, 40);
    }
  }

  function renderDrawer() {
    if (!ui.drawerStudentId) { drawerRoot.innerHTML = ""; return; }
    drawerRoot.innerHTML = D.drawer({ db: db(), ui: ui }, ui.drawerStudentId);
  }

  function refreshTables() {
    if (ui.route === "students") {
      var wrap = document.getElementById("students-table");
      if (wrap) wrap.innerHTML = P.studentsTable({ db: db(), ui: ui });
      var count = document.getElementById("students-count");
      if (count) count.textContent = countStudents() + " students";
    }
  }

  function countStudents() {
    var wrap = document.querySelectorAll("#students-table tbody tr").length;
    return wrap;
  }

  function openModal(modal) { ui.modal = modal; renderModal(); }
  function closeModal() { ui.modal = null; renderModal(); }

  /* ---------------- navigation ---------------- */

  function navigate(route) {
    if (routes.indexOf(route) === -1) route = "dashboard";
    ui.route = route;
    ui.navOpen = false;
    if (window.location.hash !== "#/" + route) {
      window.location.hash = "#/" + route;
    }
    render();
  }

  function routeFromHash() {
    var hash = String(window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return routes.indexOf(hash) !== -1 ? hash : "dashboard";
  }

  /* ---------------- actions ---------------- */

  function setTheme(theme) {
    db().settings.theme = theme;
    persist();
    T.applyTheme(theme);
    render();
  }

  function saveStudent(form) {
    var data = new FormData(form);
    var name = String(data.get("name") || "").trim();
    var className = String(data.get("className") || "").trim();
    var fee = Math.round(Number(data.get("monthlyFee")) || 0);
    var phone = T.digitsOnly(data.get("phone"));
    var id = form.getAttribute("data-id");

    if (!name) { toast("Please enter the student's name.", "err"); return; }
    if (!className) { toast("Please enter the class.", "err"); return; }
    if (fee <= 0) { toast("Monthly fee should be more than ₹0.", "err"); return; }
    if (phone && phone.length !== 10) { toast("Phone number should be 10 digits.", "err"); return; }

    var record = {
      id: id || T.uid("stu"),
      name: name,
      className: className,
      batch: String(data.get("batch") || "").trim(),
      parentName: String(data.get("parentName") || "").trim(),
      phone: phone,
      joinDate: String(data.get("joinDate") || T.todayISO()),
      monthlyFee: fee
    };

    if (id) {
      var index = db().students.findIndex(function (s) { return s.id === id; });
      if (index > -1) db().students[index] = record;
      toast(name + "'s details updated.");
    } else {
      db().students.push(record);
      toast(name + " added to your students.");
    }
    persist();
    closeModal();
    render();
  }

  function savePayment(form) {
    var studentId = form.getAttribute("data-id");
    var month = form.getAttribute("data-month") || ui.feeMonth;
    var student = T.getStudent(studentId);
    if (!student) return;
    var data = new FormData(form);
    var amount = Math.round(Number(data.get("amount")) || 0);
    var date = String(data.get("date") || T.todayISO());
    var method = String(data.get("method") || "Cash");
    var note = String(data.get("note") || "").trim();

    if (amount <= 0) { toast("Enter the amount received.", "err"); return; }
    if (date.slice(0, 7) !== month && date.slice(0, 7) > month) {
      // A payment dated after the fee month still counts to that month.
    }

    db().payments.push({
      id: T.uid("pay"),
      studentId: studentId,
      month: month,
      amount: amount,
      date: date,
      method: method,
      note: note
    });
    persist();
    closeModal();
    render();
    var row = T.studentMonth(student, month);
    toast("₹" + amount.toLocaleString("en-IN") + " recorded for " + student.name + " · " + T.monthLabel(month) +
      (row.remaining > 0 ? " (₹" + row.remaining.toLocaleString("en-IN") + " still due)" : " (fully paid)"));
  }

  function deleteStudent(id) {
    var student = T.getStudent(id);
    if (!student) return;
    openModal({
      type: "confirm", kind: "delete-student", id: id, danger: true,
      title: "Delete " + student.name + "?",
      sub: "This also removes their payment history",
      message: "This removes " + student.name + " and all " + T.paymentsFor(id).length + " payment records permanently. If you only need to stop billing, consider keeping the record.",
      confirmLabel: "Delete student"
    });
  }

  function deletePayment(id) {
    var payment = db().payments.find(function (p) { return p.id === id; });
    if (!payment) return;
    var student = T.getStudent(payment.studentId);
    openModal({
      type: "confirm", kind: "delete-payment", id: id, danger: true,
      title: "Delete this payment?",
      sub: student ? student.name + " · " + T.monthLabel(payment.month) : "",
      message: "Removing the ₹" + payment.amount.toLocaleString("en-IN") + " payment dated " + T.fmtDate(payment.date) + " will put the balance back on this student's account.",
      confirmLabel: "Delete payment"
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast("Message copied. Paste it in WhatsApp.");
      }).catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    area.remove();
    toast(ok ? "Message copied. Paste it in WhatsApp." : "Could not copy automatically. Select the message text and copy it.", ok ? "ok" : "err");
  }

  function exportStudents() {
    var month = ui.feeMonth;
    var rows = [["Student", "Class", "Batch", "Parent", "Phone", "Joining date", "Monthly fee", "Status " + T.monthLabel(month), "Paid " + T.monthLabel(month), "Remaining " + T.monthLabel(month), "Total paid"]];
    db().students.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (s) {
      var row = T.studentMonth(s, month);
      var total = T.paymentsFor(s.id).reduce(function (sum, p) { return sum + p.amount; }, 0);
      rows.push([s.name, s.className, s.batch, s.parentName, s.phone, s.joinDate, s.monthlyFee, row.status, row.paid, row.remaining, total]);
    });
    T.downloadFile("tuitiondesk-students-" + month + ".csv", T.toCSV(rows), "text/csv;charset=utf-8");
    toast("Students exported as CSV.");
  }

  function exportPayments() {
    var rows = [["Payment ID", "Student", "Class", "Batch", "Fee month", "Amount", "Payment date", "Method", "Note"]];
    db().payments.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (p) {
      var s = T.getStudent(p.studentId);
      rows.push([p.id, s ? s.name : "", s ? s.className : "", s ? s.batch : "", p.month, p.amount, p.date, p.method, p.note]);
    });
    T.downloadFile("tuitiondesk-payments-" + T.todayISO() + ".csv", T.toCSV(rows), "text/csv;charset=utf-8");
    toast("Payment records exported as CSV.");
  }

  function backup() {
    var payload = { app: "TuitionDesk", version: 1, exportedAt: new Date().toISOString(), settings: db().settings, students: db().students, payments: db().payments };
    T.downloadFile("tuitiondesk-backup-" + T.todayISO() + ".json", JSON.stringify(payload, null, 2), "application/json");
    toast("Backup downloaded. Keep it somewhere safe.");
  }

  function restoreFromFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        var next = T.normalise(parsed);
        if (!next.students.length) { toast("That file has no students in it.", "err"); return; }
        T.setDB(next);
        persist();
        T.applyTheme(next.settings.theme);
        render();
        toast("Backup restored: " + next.students.length + " students, " + next.payments.length + " payments.");
      } catch (err) {
        toast("That file could not be read as a TuitionDesk backup.", "err");
      }
    };
    reader.onerror = function () { toast("The file could not be opened.", "err"); };
    reader.readAsText(file);
  }

  /* ---------------- events ---------------- */

  document.addEventListener("click", function (event) {
    var navEl = event.target.closest("[data-nav]");
    if (navEl) {
      event.preventDefault();
      navigate(navEl.getAttribute("data-nav"));
      return;
    }

    var el = event.target.closest("[data-action]");
    if (!el) return;
    // A backdrop only closes when the backdrop itself is clicked, not a child inside it.
    if ((el.classList.contains("modal-backdrop") || el.classList.contains("drawer-backdrop")) && event.target !== el) return;
    var action = el.getAttribute("data-action");
    var id = el.getAttribute("data-id");
    var month = el.getAttribute("data-month");

    switch (action) {
      case "toggle-nav": ui.navOpen = !ui.navOpen; render(); break;
      case "close-nav": ui.navOpen = false; render(); break;
      case "toggle-theme": setTheme(db().settings.theme === "dark" ? "light" : "dark"); break;
      case "theme-light": setTheme("light"); break;
      case "theme-dark": setTheme("dark"); break;

      case "add-student": openModal({ type: "student", id: null }); break;
      case "edit-student": openModal({ type: "student", id: id }); break;
      case "delete-student": deleteStudent(id); break;
      case "student-history": ui.drawerStudentId = id; renderDrawer(); break;
      case "close-drawer": ui.drawerStudentId = null; renderDrawer(); break;

      case "clear-filters":
        ui.search = ""; ui.classFilter = ""; ui.batchFilter = ""; ui.statusFilter = "";
        render();
        break;

      case "month-prev": ui.feeMonth = T.shiftMonth(ui.feeMonth, -1); render(); break;
      case "month-next": ui.feeMonth = T.shiftMonth(ui.feeMonth, 1); render(); break;
      case "month-today": ui.feeMonth = T.currentMonthKey(); render(); break;

      case "record-payment": ui.modal = { type: "payment", id: id, month: ui.feeMonth }; renderModal(); break;
      case "receipt": ui.modal = { type: "receipt", id: id, month: month || ui.feeMonth }; renderModal(); break;

      case "remind-student": {
        var student = T.getStudent(id);
        if (!student) break;
        var overdue = T.overdueByStudent(ui.feeMonth).find(function (o) { return o.student.id === id; });
        var row = T.studentMonth(student, ui.feeMonth);
        var totalDue = row.remaining + (overdue ? overdue.amount : 0);
        if (!student.phone || T.digitsOnly(student.phone).length < 10) {
          toast("Add a 10-digit phone number for " + student.name + " first.", "err");
          openModal({ type: "student", id: id });
          break;
        }
        window.open(D.whatsappLink(student, totalDue, ui.feeMonth, overdue ? overdue.amount : 0), "_blank", "noopener");
        toast("WhatsApp opened with the message ready to send.");
        break;
      }

      case "copy-reminder": {
        var st = T.getStudent(id);
        if (!st) break;
        var ov = T.overdueByStudent(month || ui.feeMonth).find(function (o) { return o.student.id === id; });
        var r = T.studentMonth(st, month || ui.feeMonth);
        copyText(D.reminderMessage(st, r.remaining + (ov ? ov.amount : 0), month || ui.feeMonth, ov ? ov.amount : 0));
        break;
      }

      case "delete-payment": deletePayment(id); break;

      case "fill-full": case "fill-half": {
        var amountInput = document.getElementById("p-amount");
        if (amountInput) { amountInput.value = el.getAttribute("data-amount"); amountInput.focus(); }
        break;
      }

      case "print-receipt": window.print(); break;
      case "download-receipt": {
        var s2 = T.getStudent(id);
        if (!s2) break;
        var html = D.standaloneReceiptHTML(s2, month || ui.feeMonth);
        T.downloadFile("receipt-" + s2.name.replace(/\s+/g, "-").toLowerCase() + "-" + (month || ui.feeMonth) + ".html", html, "text/html;charset=utf-8");
        toast("Receipt downloaded. Open it and print or save as PDF.");
        break;
      }

      case "close-modal": closeModal(); break;

      case "confirm-delete-student": {
        var sid = id;
        var student2 = T.getStudent(sid);
        db().students = db().students.filter(function (s) { return s.id !== sid; });
        db().payments = db().payments.filter(function (p) { return p.studentId !== sid; });
        if (ui.drawerStudentId === sid) ui.drawerStudentId = null;
        persist(); closeModal(); render();
        toast((student2 ? student2.name : "Student") + " removed.");
        break;
      }

      case "confirm-delete-payment": {
        db().payments = db().payments.filter(function (p) { return p.id !== id; });
        persist(); closeModal(); render();
        toast("Payment deleted.");
        break;
      }

      case "reset-demo":
        openModal({
          type: "confirm", kind: "reset-demo", danger: true,
          title: "Reset to demo data?",
          sub: "Your current students and payments will be replaced",
          message: "This replaces everything in this browser with the original demo: 22 students and six months of fee records. Download a backup first if you have real data you want to keep.",
          confirmLabel: "Reset demo data"
        });
        break;

      case "confirm-reset-demo":
        T.setDB(T.resetDB());
        T.applyTheme(db().settings.theme);
        closeModal();
        ui.feeMonth = T.currentMonthKey();
        render();
        toast("Demo data restored.");
        break;

      case "export-students": exportStudents(); break;
      case "export-payments": exportPayments(); break;
      case "backup": backup(); break;
      case "restore": {
        var input = document.getElementById("restore-input");
        if (input) input.click();
        break;
      }
      case "reset-template": {
        db().settings.reminderTemplate = D.DEFAULT_TEMPLATE;
        persist(); render();
        toast("Reminder message reset to the default.");
        break;
      }
      default: break;
    }
  });

  document.addEventListener("input", function (event) {
    if (event.target && event.target.id === "student-search") {
      ui.search = event.target.value;
      var wrap = document.getElementById("students-table");
      if (wrap) wrap.innerHTML = P.studentsTable({ db: db(), ui: ui });
      var count = document.getElementById("students-count");
      if (count) {
        var shown = wrap ? wrap.querySelectorAll("tbody tr").length : 0;
        count.textContent = shown + " of " + db().students.length + " students";
      }
    }
  });

  document.addEventListener("change", function (event) {
    var el = event.target;
    if (!el) return;
    if (el.getAttribute && el.getAttribute("data-filter")) {
      var key = el.getAttribute("data-filter");
      if (key === "class") ui.classFilter = el.value;
      if (key === "batch") ui.batchFilter = el.value;
      if (key === "status") ui.statusFilter = el.value;
      render();
      return;
    }
    if (el.getAttribute && el.getAttribute("data-month-pick")) {
      var parts = ui.feeMonth.split("-");
      var which = el.getAttribute("data-month-pick");
      if (which === "month") ui.feeMonth = parts[0] + "-" + String(Number(el.value)).padStart(2, "0");
      if (which === "year") ui.feeMonth = el.value + "-" + parts[1];
      render();
      return;
    }
    if (el.id === "restore-input" && el.files && el.files[0]) {
      restoreFromFile(el.files[0]);
    }
  });

  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!form || !form.id) return;
    if (form.id === "student-form") { event.preventDefault(); saveStudent(form); return; }
    if (form.id === "payment-form") { event.preventDefault(); savePayment(form); return; }
    if (form.id === "settings-form") {
      event.preventDefault();
      var data = new FormData(form);
      db().settings.teacherName = String(data.get("teacherName") || "").trim();
      db().settings.centreName = String(data.get("centreName") || "").trim();
      db().settings.upiId = String(data.get("upiId") || "").trim();
      db().settings.reminderNote = String(data.get("reminderNote") || "").trim();
      db().settings.reminderTemplate = String(data.get("reminderTemplate") || "").trim() || D.DEFAULT_TEMPLATE;
      persist();
      render();
      toast("Details saved. Receipts and reminders will use them.");
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      if (ui.modal) { closeModal(); return; }
      if (ui.drawerStudentId) { ui.drawerStudentId = null; renderDrawer(); return; }
      if (ui.navOpen) { ui.navOpen = false; render(); }
    }
    if (event.key === "/" && !/input|textarea|select/i.test((event.target.tagName || ""))) {
      var search = document.getElementById("student-search");
      if (search) { event.preventDefault(); search.focus(); }
    }
  });

  window.addEventListener("hashchange", function () {
    var route = routeFromHash();
    if (route !== ui.route) { ui.route = route; render(); }
  });

  window.addEventListener("popstate", function () {
    var route = routeFromHash();
    if (route !== ui.route) { ui.route = route; render(); }
  });

  /* ---------------- boot ---------------- */

  T.setDB(T.load());
  T.applyTheme(db().settings.theme);
  ui.route = routeFromHash();
  ui.feeMonth = T.currentMonthKey();
  render();

  window.TuitionDesk = {
    render: render,
    navigate: navigate,
    toast: toast,
    state: function () { return { db: db(), ui: ui }; }
  };
})();
