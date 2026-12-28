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
  var SIGNED_OUT_HASH = "#/signin";
  var session = { signedIn: false };
  // While a modal, the student drawer or the phone menu is open, the page behind
  // it is pinned: locked, y is where it was, so closing puts it back exactly.
  var scrollLock = { locked: false, y: 0 };

  // We restore scroll positions ourselves, per history entry. The browser's own
  // attempt fights ours and lands the page half way down after Back.
  try {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  } catch (err) { /* older browsers: nothing to turn off */ }

  function db() { return T.getDB(); }

  function errorText(err) {
    if (err && err.message) return err.message;
    return "Could not reach the server. Check your connection and try again.";
  }

  function busy(form, label) {
    var submit = form ? form.querySelector('button[type="submit"]') : null;
    if (!submit) return;
    if (label) {
      submit.setAttribute("data-label", submit.innerHTML);
      submit.textContent = label;
      submit.setAttribute("data-busy", "1");
    } else {
      if (submit.getAttribute("data-label")) submit.innerHTML = submit.getAttribute("data-label");
      submit.removeAttribute("data-busy");
    }
    submit.disabled = !!label;
    syncPhoneState(form);
  }

  // The WhatsApp number is required and has to be a real Indian mobile number:
  // ten digits starting 6-9. The field carries its own message, the Add / Save
  // button stays disabled until it passes, and the form refuses to submit.
  function phoneProblem(value) {
    var digits = String(value || "").replace(/\D/g, "");
    if (!digits) return "Enter the student's WhatsApp number.";
    if (digits.length !== 10) return "Enter a 10-digit mobile number. " + digits.length + " of 10 digits entered.";
    if (!/^[6-9]/.test(digits)) return "An Indian mobile number starts with 6, 7, 8 or 9.";
    if (/^(\d)\1{9}$/.test(digits)) return "That is one digit repeated. Enter the real mobile number.";
    return "";
  }

  function syncPhoneState(form) {
    if (!form || form.id !== "student-form") return false;
    var phone = form.querySelector("#f-phone");
    if (!phone) return false;
    var problem = phoneProblem(phone.value);
    var invalid = !!problem;
    var field = document.getElementById("f-phone-field") || phone.parentNode;
    if (field && field.classList) field.classList.toggle("invalid", invalid);
    phone.setAttribute("aria-invalid", invalid ? "true" : "false");
    var msg = document.getElementById("f-phone-msg");
    if (msg) {
      msg.hidden = !invalid;
      msg.textContent = problem;
    }
    var submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = invalid || submit.getAttribute("data-busy") === "1";
    return invalid;
  }

  /* ---------------- toasts ---------------- */

  function toast(message, kind, action) {
    var type = kind || "ok";
    var icon = type === "err" ? T.icons.alert : type === "info" ? T.icons.info : T.icons.check;
    var el = document.createElement("div");
    el.className = "toast " + type;
    el.innerHTML = icon + "<div>" + T.esc(message) + "</div>";
    var dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      el.classList.add("leaving");
      setTimeout(function () { el.remove(); }, 220);
    }
    if (action && action.label && typeof action.onClick === "function") {
      // A toast that offers one thing back, such as undoing a payment.
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = action.label;
      btn.addEventListener("click", function () {
        btn.disabled = true;
        dismiss();
        action.onClick();
      });
      el.appendChild(btn);
    }
    toastStack.appendChild(el);
    // The Undo toast gets three seconds; a plain confirmation gets three and a
    // half. Undo is the one thing here that can still be tapped, so a finger on
    // the toast - or a keyboard focus inside it - holds it open rather than
    // letting it fade out from under the tap.
    var life = action ? 3000 : 3400;
    var timer = setTimeout(dismiss, life);
    function hold() { clearTimeout(timer); }
    function release() {
      clearTimeout(timer);
      timer = setTimeout(dismiss, 1200);
    }
    el.addEventListener("pointerenter", hold);
    el.addEventListener("pointerdown", hold);
    el.addEventListener("focusin", hold);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointerleave", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("focusout", release);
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

  function syncScrim() {
    var scrim = appEl.querySelector(".nav-scrim");
    if (ui.navOpen && !scrim) {
      appEl.insertAdjacentHTML("afterbegin", '<div class="nav-scrim" data-action="close-nav"></div>');
    } else if (!ui.navOpen && scrim) {
      scrim.remove();
    }
  }

  // Opening and closing the phone menu must not rebuild the sidebar: the slide
  // is a CSS transition on that element, and a fresh element would jump.
  function syncNav() {
    syncScrim();
    document.body.classList.toggle("nav-open", !!ui.navOpen);
    syncScrollLock();
  }

  // Same markup in, same markup out: the sidebar and topbar stay put while only
  // the page body changes, so nothing flashes or jumps. The sidebar is updated
  // in place so its own hover and active transitions keep running.
  var topbarHtml = "";

  function syncSidebar(s) {
    var items = appEl.querySelectorAll("#sidebar .nav-item");
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle("active", items[i].getAttribute("data-nav") === s.ui.route);
    }
    var reminders = appEl.querySelector('#sidebar .nav-item[data-nav="reminders"]');
    if (reminders) {
      var overdue = T.overdueByStudent(s.ui.feeMonth).length;
      var badge = reminders.querySelector(".nav-count");
      if (overdue) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "nav-count";
          reminders.appendChild(badge);
        }
        badge.textContent = overdue;
      } else if (badge) {
        badge.remove();
      }
    }
  }

  function syncTopbar(s) {
    var html = V.topbar(s);
    if (html === topbarHtml) return;
    var focusedAction = document.activeElement && appEl.querySelector(".topbar") &&
      appEl.querySelector(".topbar").contains(document.activeElement) && document.activeElement.getAttribute
      ? document.activeElement.getAttribute("data-action") : null;
    var head = appEl.querySelector(".topbar");
    if (head) head.outerHTML = html;
    topbarHtml = html;
    if (focusedAction) {
      var again = appEl.querySelector('.topbar [data-action="' + focusedAction + '"]');
      if (again) { try { again.focus({ preventScroll: true }); } catch (err) { again.focus(); } }
    }
  }

  // opts.routeChange: this render is a page change, so the content plays its
  // short entrance animation. opts.scroll: where to land ("top" or a number).
  function render(opts) {
    var options = opts || {};
    if (!signedIn()) { showSignIn(); return; }
    // A month is only ever a zero-padded "YYYY-MM" key. Anything else that got
    // in (an old picker bug, a restored backup) falls back to this month rather
    // than travelling into a database write.
    ui.feeMonth = T.clampMonth(ui.feeMonth);
    var s = { db: db(), ui: ui };
    if (!appEl.querySelector("#sidebar")) {
      appEl.innerHTML = V.shell(s, contentFor(ui.route));
      topbarHtml = "";
    } else {
      syncSidebar(s);
      syncTopbar(s);
      var main = document.getElementById("main");
      if (main) main.innerHTML = contentFor(ui.route);
    }
    syncNav();
    var contentEl = document.getElementById("main");
    if (contentEl) {
      contentEl.classList.toggle("route-in", !!options.routeChange);
      if (options.routeChange) {
        window.clearTimeout(contentEl._riseTimer);
        contentEl._riseTimer = window.setTimeout(function () {
          contentEl.classList.remove("route-in");
        }, 420);
      }
    }
    renderModal();
    renderDrawer();
    if (options.scroll !== undefined) applyScroll(options.scroll);
  }

  function renderModal() {
    if (!ui.modal) { modalRoot.innerHTML = ""; syncScrollLock(); return; }
    var html = "";
    if (ui.modal.type === "student") html = D.modalStudent({ db: db(), ui: ui }, ui.modal.id);
    else if (ui.modal.type === "payment") html = D.modalPayment({ db: db(), ui: ui }, ui.modal.id, ui.modal.month || ui.feeMonth, ui.modal.preset);
    else if (ui.modal.type === "receipt") html = D.modalReceipt({ db: db(), ui: ui }, ui.modal.id, ui.modal.month || ui.feeMonth);
    else if (ui.modal.type === "confirm") html = D.modalConfirm(ui.modal);
    else if (ui.modal.type === "privacy") html = D.modalPrivacy();
    else if (ui.modal.type === "qr-missing") html = D.modalQrMissing();
    else if (ui.modal.type === "qr-preview") html = D.modalQrPreview({ db: db(), ui: ui }, ui.modal.id);
    modalRoot.innerHTML = html;
    syncPhoneState(modalRoot.querySelector("#student-form"));
    var focusEl = modalRoot.querySelector("input, select, textarea");
    if (focusEl && window.matchMedia("(min-width: 721px)").matches) {
      setTimeout(function () { try { focusEl.focus(); } catch (e) {} }, 40);
    }
    syncScrollLock();
  }

  function renderDrawer() {
    if (!ui.drawerStudentId) { drawerRoot.innerHTML = ""; syncScrollLock(); return; }
    drawerRoot.innerHTML = D.drawer({ db: db(), ui: ui }, ui.drawerStudentId);
    syncScrollLock();
  }

  /* ---------------- overlay scroll lock ---------------- */

  function overlayOpen() {
    return !!(ui.modal || ui.drawerStudentId || ui.navOpen);
  }

  // Pin the body where it is. The scrollbar's width is added back as padding so
  // nothing shifts sideways when the scrollbar goes away.
  function lockBackground() {
    if (scrollLock.locked) return;
    scrollLock.y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var gap = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    document.documentElement.classList.add("scroll-locked");
    document.body.classList.add("scroll-locked");
    document.body.style.top = (-scrollLock.y) + "px";
    if (gap) document.body.style.paddingRight = gap + "px";
    scrollLock.locked = true;
  }

  function unlockBackground() {
    if (!scrollLock.locked) return;
    var y = scrollLock.y;
    scrollLock.locked = false;
    document.documentElement.classList.remove("scroll-locked");
    document.body.classList.remove("scroll-locked");
    document.body.style.top = "";
    document.body.style.paddingRight = "";
    try { window.scrollTo(0, y); } catch (err) { /* ignore */ }
  }

  // Called after every change to a modal, the drawer or the phone menu, so any
  // way of closing one (button, backdrop, Escape, Back) unlocks the page.
  function syncScrollLock() {
    if (overlayOpen()) lockBackground();
    else unlockBackground();
  }

  function refreshTables() {
    if (ui.route === "students") {
      var wrap = document.getElementById("students-table");
      if (wrap) wrap.innerHTML = P.studentsTable({ db: db(), ui: ui });
      var count = document.getElementById("students-count");
      if (count) count.textContent = T.plural(countStudents(), "student");
    }
  }

  function countStudents() {
    var wrap = document.querySelectorAll("#students-table tbody tr").length;
    return wrap;
  }

  function openModal(modal) { ui.modal = modal; renderModal(); }
  function closeModal() { ui.modal = null; renderModal(); }

  /* ---------------- navigation ---------------- */

  // May this page show the app at all? Signing out drops the session in TDCloud,
  // so a route left behind in history can never render app content again.
  function signedIn() {
    return session.signedIn && !!(window.TDCloud && TDCloud.hasSession());
  }

  function hashFor(route) { return "#/" + route; }

  function currentScroll() {
    if (scrollLock.locked) return scrollLock.y;
    return window.pageYOffset || document.documentElement.scrollTop || 0;
  }

  function setUrl(mode, route) {
    var url = route === "signin" ? SIGNED_OUT_HASH : hashFor(route);
    var state = { route: route, scroll: mode === "replace" ? currentScroll() : 0 };
    try {
      if (mode === "replace") window.history.replaceState(state, "", url);
      else window.history.pushState(state, "", url);
    } catch (err) {
      window.location.hash = url;
    }
  }

  // Remember where the page was, on the entry being left, so Back can return there.
  function rememberScroll() {
    try {
      window.history.replaceState({ route: ui.route, scroll: currentScroll() }, "",
        window.location.hash || hashFor(ui.route));
    } catch (err) { /* the entry keeps its old state; nothing breaks */ }
  }

  function applyScroll(target) {
    var y = target === "top" ? 0 : Number(target) || 0;
    window.requestAnimationFrame(function () {
      try { window.scrollTo(0, y); } catch (err) { /* ignore */ }
    });
  }

  // Nothing a signed-out visitor must not see: data, modal, drawer, filters, route.
  function clearViewState() {
    T.setDB(T.emptyDB());
    ui.route = "dashboard";
    ui.feeMonth = T.currentMonthKey();
    ui.search = "";
    ui.classFilter = "";
    ui.batchFilter = "";
    ui.statusFilter = "";
    ui.showArchived = false;
    ui.navOpen = false;
    ui.modal = null;
    ui.drawerStudentId = null;
    modalRoot.innerHTML = "";
    drawerRoot.innerHTML = "";
    toastStack.innerHTML = "";
    document.body.classList.remove("nav-open");
    unlockBackground();
  }

  // The sign-in boundary. The signed-in route is replaced in history, not pushed,
  // so Back leaves the app behind instead of walking into a page of it.
  function showSignIn() {
    session.signedIn = false;
    clearViewState();
    setUrl("replace", "signin");
    TDAuth.render("signin");
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  function navigate(route, opts) {
    var options = opts || {};
    if (!signedIn()) { showSignIn(); return; }
    if (routes.indexOf(route) === -1) route = "dashboard";
    var sameRoute = route === ui.route && !options.force;
    ui.route = route;
    ui.navOpen = false;
    if (sameRoute) {
      if (window.location.hash !== hashFor(route)) setUrl("replace", route);
      render({ scroll: "top" });
      return;
    }
    rememberScroll();
    setUrl(options.replace ? "replace" : "push", route);
    render({ routeChange: true, scroll: "top" });
  }

  function routeFromHash() {
    var hash = String(window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return routes.indexOf(hash) !== -1 ? hash : "";
  }

  // Back, Forward, a typed hash and a stale entry all arrive here first. A
  // signed-out visitor never gets past the session check.
  function syncFromLocation() {
    if (!signedIn()) { showSignIn(); return; }
    var route = routeFromHash();
    if (!route) {
      // Not one of our pages (a skip link, or the sign-in boundary): put the URL
      // back to the page actually on screen.
      if (window.location.hash !== hashFor(ui.route)) setUrl("replace", ui.route);
      return;
    }
    if (route === ui.route) return;
    ui.route = route;
    ui.navOpen = false;
    ui.modal = null;
    ui.drawerStudentId = null;
    var state = window.history.state;
    render({ routeChange: true, scroll: state && typeof state.scroll === "number" ? state.scroll : 0 });
  }

  /* ---------------- actions ---------------- */

  function setTheme(theme) {
    db().settings.theme = theme;
    T.applyTheme(theme);
    if (window.TDCloud) TDCloud.rememberTheme(theme);
    render();
    // Remember it on the account too, so it follows the teacher to another device.
    TDStore.saveSettings(db().settings).catch(function () { /* the device keeps the theme anyway */ });
  }

  async function saveStudent(form) {
    var data = new FormData(form);
    var name = String(data.get("name") || "").trim();
    var className = String(data.get("className") || "").trim();
    var fee = Math.round(Number(data.get("monthlyFee")) || 0);
    var phone = T.digitsOnly(data.get("phone"));
    var id = form.getAttribute("data-id");

    if (!name) { toast("Please enter the student's name.", "err"); return; }
    if (!className) { toast("Please choose the class.", "err"); return; }
    if (fee <= 0) { toast("Monthly fee should be more than ₹0.", "err"); return; }
    // The number is required, and the message sits on the field rather than in a
    // toast: the form scrolls to it and stops.
    if (phoneProblem(phone)) {
      syncPhoneState(form);
      var phoneField = form.querySelector("#f-phone");
      if (phoneField) { try { phoneField.focus(); } catch (e) {} }
      return;
    }

    var record = {
      name: name,
      className: className,
      batch: String(data.get("batch") || "").trim(),
      parentName: String(data.get("parentName") || "").trim(),
      phone: phone,
      joinDate: String(data.get("joinDate") || T.todayISO()),
      monthlyFee: fee
    };

    busy(form, "Saving…");
    try {
      if (id) {
        var updated = await TDStore.updateStudent(id, record);
        var index = db().students.findIndex(function (s) { return s.id === id; });
        if (index > -1) db().students[index] = updated;
        closeModal();
        render();
        toast(name + "'s details updated.");
      } else {
        var created = await TDStore.addStudent(record);
        db().students.push(created);
        closeModal();
        render();
        toast(name + " added to your students.");
      }
    } catch (err) {
      busy(form, "");
      toast(errorText(err), "err");
    }
  }

  /* ---------------- payments: optimistic, then reconciled ----------------
   * A teacher who taps "record" expects the numbers to move on that tap, not a
   * second later. Every payment is written into the local list first and the
   * screen is drawn from it, then the server is asked. If the server refuses,
   * the record comes straight back out, the screen is drawn again and the
   * failure is said out loud - a payment is never left showing that did not save.
   */
  var tempSeq = 0;

  function optimisticAddPayment(payment) {
    var temp = {
      id: "temp-" + Date.now() + "-" + (++tempSeq),
      studentId: payment.studentId,
      month: payment.month,
      amount: Math.max(1, Math.round(Number(payment.amount) || 0)),
      date: payment.date || T.todayISO(),
      method: payment.method || "Cash",
      note: payment.note || "",
      pending: true
    };
    db().payments.push(temp);
    return temp;
  }

  function dropTempPayment(temp) {
    var list = db().payments;
    var i = list.indexOf(temp);
    if (i > -1) list.splice(i, 1);
  }

  // The server's record replaces the placeholder: its id, and whatever it
  // decided to store, so the screen ends up showing what was actually saved.
  function settleTempPayment(temp, saved) {
    if (!saved || !saved.id) { dropTempPayment(temp); return false; }
    temp.id = saved.id;
    temp.amount = saved.amount;
    temp.date = saved.date;
    temp.method = saved.method;
    temp.note = saved.note;
    delete temp.pending;
    return true;
  }

  function drawAfterPayment(studentId) {
    render();
    if (studentId && ui.drawerStudentId === studentId) renderDrawer();
  }

  async function savePayment(form) {
    var studentId = form.getAttribute("data-id");
    var month = T.normaliseMonth(form.getAttribute("data-month") || ui.feeMonth);
    var student = T.getStudent(studentId);
    if (!student) return;
    var data = new FormData(form);
    var amount = Math.round(Number(data.get("amount")) || 0);
    var date = String(data.get("date") || T.todayISO());
    var method = String(data.get("method") || "Cash");
    var note = String(data.get("note") || "").trim();

    if (amount <= 0) { toast("Enter the amount received.", "err"); return; }

    var entry = { studentId: studentId, month: month, amount: amount, date: date, method: method, note: note };
    var temp = optimisticAddPayment(entry);
    closeModal();
    drawAfterPayment(studentId);
    try {
      var saved = await TDStore.addPayment(entry);
      settleTempPayment(temp, saved);
      drawAfterPayment(studentId);
      var row = T.studentMonth(student, month);
      toast("₹" + amount.toLocaleString("en-IN") + " recorded for " + student.name + " · " + T.monthLabel(month) +
        (row.remaining > 0 ? " (₹" + row.remaining.toLocaleString("en-IN") + " still due)" : " (fully paid)"));
    } catch (err) {
      dropTempPayment(temp);
      drawAfterPayment(studentId);
      toast("Payment not saved. " + errorText(err) + " " + student.name + "'s balance is back where it was.", "err");
      // Hand the form back with the same values, so nothing has to be retyped.
      ui.modal = { type: "payment", id: studentId, month: month, preset: entry };
      renderModal();
    }
  }

  // One tap on what is still due: the full remaining amount, today, by UPI.
  // Anything unusual (cash, a part payment, an earlier date, a note) stays in
  // the Record payment form behind "Other amount".
  async function quickPay(button) {
    if (!button || button.getAttribute("data-busy")) return;
    var studentId = button.getAttribute("data-id");
    var month = T.normaliseMonth(button.getAttribute("data-month") || ui.feeMonth);
    var student = T.getStudent(studentId);
    if (!student) return;
    var row = T.studentMonth(student, month);
    if (row.remaining <= 0) { render(); return; }
    var amount = row.remaining;
    var entry = { studentId: studentId, month: month, amount: amount, date: T.todayISO(), method: "UPI", note: "" };
    var temp = optimisticAddPayment(entry);
    drawAfterPayment(studentId);
    try {
      var saved = await TDStore.addPayment(entry);
      settleTempPayment(temp, saved);
      drawAfterPayment(studentId);
      var after = T.studentMonth(student, month);
      toast(T.money(amount) + " recorded for " + student.name + " · " + T.monthLabel(month) +
        (after.remaining > 0 ? " (" + T.money(after.remaining) + " still due)" : " (fully paid)"), "ok", {
        label: "Undo",
        onClick: function () { undoSinglePayment(saved.id); }
      });
    } catch (err) {
      dropTempPayment(temp);
      drawAfterPayment(studentId);
      toast("Payment not saved. " + errorText(err) + " " + student.name + "'s balance is back where it was.", "err");
    }
  }

  // A reminder is one tap into WhatsApp. Nothing is asked before it: a
  // question in front of the send is a question in the way of the only thing
  // this button exists to do. The one thing still checked is that something is
  // owed - a row drawn before a payment was recorded can still be on screen,
  // and chasing a parent who has paid is the worst thing this tool can do.
  function stillOwed(link) {
    var student = T.getStudent(link.getAttribute("data-id"));
    if (!student) return false;
    var month = T.normaliseMonth(link.getAttribute("data-month") || ui.feeMonth);
    var row = T.studentMonth(student, month);
    var earlier = T.overdueByStudent(month).find(function (o) { return o.student.id === student.id; });
    if (row.remaining > 0 || earlier) return true;
    render();
    toast(student.name + " is already fully paid for " + T.monthLabel(month) + ".", "info");
    return false;
  }

  // Undo a one-tap payment. It deletes the record it just made, which is the
  // same delete the history uses, so nothing is left half-applied.
  async function undoSinglePayment(paymentId) {
    var list = db().payments;
    var i = list.findIndex(function (p) { return p.id === paymentId; });
    if (i === -1) return;
    var removed = list.splice(i, 1)[0];
    render();
    if (ui.drawerStudentId) renderDrawer();
    try {
      await TDStore.deletePayment(paymentId);
      toast("Payment undone.");
    } catch (err) {
      // It is still on the server, so it goes back on the screen where it was.
      list.splice(Math.min(i, list.length), 0, removed);
      render();
      if (ui.drawerStudentId) renderDrawer();
      toast("Could not undo: " + errorText(err) + " The payment is still recorded.", "err");
    }
  }

  /* ---------------- QR code ---------------- */

  // Big photos are shrunk in the browser before they are saved, so the account
  // row stays small and the QR is still sharp enough to scan.
  var QR_MAX_SIDE = 720;

  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || "")) { reject(new Error("Choose an image file (PNG or JPG).")); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("That file could not be read.")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("That file is not a picture the browser can open.")); };
        img.onload = function () {
          var scale = Math.min(1, QR_MAX_SIDE / Math.max(img.width || 1, img.height || 1));
          var w = Math.max(1, Math.round((img.width || 1) * scale));
          var h = Math.max(1, Math.round((img.height || 1) * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          var out = canvas.toDataURL("image/png");
          if (out.length > 700000) out = canvas.toDataURL("image/jpeg", 0.92);
          resolve(out);
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function dataUrlParts(dataUrl) {
    var match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(String(dataUrl || ""));
    if (!match) return null;
    return { type: match[1] || "image/png", base64: !!match[2], data: match[3] || "" };
  }

  // The saved QR as a real File, which is what a share sheet takes.
  function qrFile(dataUrl) {
    var parts = dataUrlParts(dataUrl);
    if (!parts) return null;
    try {
      var binary = parts.base64 ? atob(parts.data) : decodeURIComponent(parts.data);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      var ext = parts.type === "image/jpeg" ? "jpg" : "png";
      return new File([bytes], "upi-qr." + ext, { type: parts.type });
    } catch (err) {
      return null;
    }
  }

  async function saveQr(dataUrl) {
    var saved = await TDStore.saveSettings(Object.assign({}, db().settings, { qrCode: dataUrl || "" }));
    db().settings = Object.assign({}, db().settings, saved);
    render();
  }

  async function qrPicked(input) {
    var file = input && input.files && input.files[0];
    if (!file) return;
    toast("Saving your QR code…", "info");
    try {
      await saveQr(await shrinkImage(file));
      toast("QR code saved. Reminders can share it now.", "ok");
    } catch (err) {
      toast(errorText(err), "err");
    } finally {
      try { input.value = ""; } catch (err) { /* nothing to reset */ }
    }
  }

  // The share sheet is the only honest route for a picture: WhatsApp takes text
  // through a link but not an image. Where the browser cannot share files, the
  // QR is shown with a download button instead of pretending it went.
  async function shareQr(studentId) {
    var qr = db().settings.qrCode;
    if (!qr) { openModal({ type: "qr-missing" }); return; }
    var file = qrFile(qr);
    if (!file) { openModal({ type: "qr-preview", id: studentId }); return; }
    var student = studentId ? T.getStudent(studentId) : null;
    var s = db().settings;
    var bits = [];
    if (s.centreName || s.teacherName) bits.push("Tuition fees · " + (s.centreName || s.teacherName));
    if (s.upiId) bits.push("UPI: " + s.upiId);
    var payload = { files: [file], title: "UPI QR code" };
    if (bits.length) payload.text = bits.join(" · ");
    var shareable = false;
    try {
      shareable = !!(navigator.share && (!navigator.canShare || navigator.canShare(payload)));
    } catch (err) { shareable = false; }
    if (shareable) {
      try {
        await navigator.share(payload);
        toast("QR shared. Pick WhatsApp, then " + (student ? (student.parentName || student.name) : "the parent") + ".", "ok");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    openModal({ type: "qr-preview", id: studentId });
  }

  function downloadQr() {
    var qr = db().settings.qrCode;
    if (!qr) { closeModal(); openModal({ type: "qr-missing" }); return; }
    var parts = dataUrlParts(qr);
    var ext = parts && parts.type === "image/jpeg" ? "jpg" : "png";
    var link = document.createElement("a");
    link.href = qr;
    link.download = "upi-qr." + ext;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    setTimeout(function () { link.remove(); }, 1200);
    toast("QR code downloaded. Attach it in WhatsApp.");
  }

  function deleteStudent(id) {
    var student = T.getStudent(id);
    if (!student) return;
    openModal({
      type: "confirm", kind: "delete-student", id: id, danger: true,
      title: "Delete " + student.name + "?",
      sub: "This also removes their payment history",
      message: "This removes " + student.name + " and " + T.plural(T.paymentsFor(id).length, "payment record") + " permanently. If the student has left tuition, use Archive instead: it stops the billing and keeps the payment history.",
      confirmLabel: "Delete student"
    });
  }

  function archiveStudent(id) {
    var student = T.getStudent(id);
    if (!student) return;
    var count = T.paymentsFor(id).length;
    openModal({
      type: "confirm", kind: "archive-student", id: id,
      title: "Archive " + student.name + "?",
      sub: "Stops the billing, keeps the history",
      message: "This takes " + student.name + " off the students list, out of this month's expected fees and out of pending. Their " + count + " payment record" + (count === 1 ? "" : "s") + " and receipts stay exactly as they are, and you can restore them any time.",
      confirmLabel: "Archive student"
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
    var rows = [["Student", "Class", "Batch", "Parent", "Phone", "Joining date", "Monthly fee", "Status " + T.monthLabel(month), "Paid " + T.monthLabel(month), "Remaining " + T.monthLabel(month), "Total paid", "Archived"]];
    db().students.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (s) {
      var row = T.studentMonth(s, month);
      var total = T.paymentsFor(s.id).reduce(function (sum, p) { return sum + p.amount; }, 0);
      rows.push([s.name, s.className, s.batch, s.parentName, s.phone, s.joinDate, s.monthlyFee, row.status, row.paid, row.remaining, total, s.archived ? "Yes" : "No"]);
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
    reader.onload = async function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        var payload = T.normalise(parsed);
        if (!payload.students.length) { toast("That file has no students in it.", "err"); return; }
        toast("Restoring backup…", "info");
        var fresh = await TDStore.importBackup({
          students: payload.students,
          payments: payload.payments,
          settings: payload.settings
        });
        T.setDB(fresh);
        T.applyTheme(fresh.settings.theme);
        render();
        toast("Backup restored: " + fresh.students.length + " students, " + fresh.payments.length + " payments.");
      } catch (err) {
        toast(errorText(err), "err");
      }
    };
    reader.onerror = function () { toast("The file could not be opened.", "err"); };
    reader.readAsText(file);
  }

  /* ---------------- events ---------------- */

  document.addEventListener("click", async function (event) {
    // A reminder on a phone hands WhatsApp off from this page, so the tap has
    // to be picked up even when the app never takes over (WhatsApp not
    // installed, or a browser that only looks like a phone). The same tab then
    // moves on to the wa.me link instead of the tap doing nothing.
    var waLink = event.target.closest("a[data-wa-fallback]");
    if (waLink) {
      var tookOver = document.hidden;
      var noteHandoff = function () { if (document.hidden) tookOver = true; };
      var noteBlur = function () { tookOver = true; };
      document.addEventListener("visibilitychange", noteHandoff);
      window.addEventListener("blur", noteBlur);
      window.setTimeout(function () {
        document.removeEventListener("visibilitychange", noteHandoff);
        window.removeEventListener("blur", noteBlur);
        if (tookOver || document.hidden) return;
        window.location.href = waLink.getAttribute("data-wa-fallback");
      }, 2000);
    }

    // Straight into WhatsApp, with the message already written. The only thing
    // that can stop the tap is having nothing left to chase (see stillOwed).
    var remindLink = event.target.closest("a[data-remind]");
    if (remindLink && !stillOwed(remindLink)) {
      event.preventDefault();
      return;
    }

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
      case "toggle-nav": ui.navOpen = !ui.navOpen; syncNav(); break;
      case "close-nav": ui.navOpen = false; syncNav(); break;
      case "toggle-theme": setTheme(db().settings.theme === "dark" ? "light" : "dark"); break;
      case "theme-light": setTheme("light"); break;
      case "theme-dark": setTheme("dark"); break;

      case "add-student": openModal({ type: "student", id: null }); break;
      case "edit-student": openModal({ type: "student", id: id }); break;
      case "delete-student": deleteStudent(id); break;
      case "archive-student": archiveStudent(id); break;
      case "toggle-archived": ui.showArchived = !ui.showArchived; render(); break;

      case "confirm-archive-student": {
        var archiveId = id;
        var archiving = T.getStudent(archiveId);
        var archIndex = db().students.findIndex(function (s) { return s.id === archiveId; });
        var archBefore = archIndex > -1 ? db().students[archIndex] : null;
        closeModal();
        if (archBefore) {
          db().students[archIndex] = Object.assign({}, archBefore, { archived: true, archivedAt: new Date().toISOString() });
        }
        render();
        if (ui.drawerStudentId === archiveId) renderDrawer();
        try {
          var archivedRow = await TDStore.setArchived(archiveId, true);
          var archIndex2 = db().students.findIndex(function (s) { return s.id === archiveId; });
          if (archIndex2 > -1) db().students[archIndex2] = archivedRow;
        } catch (err) {
          var archIndex3 = db().students.findIndex(function (s) { return s.id === archiveId; });
          if (archIndex3 > -1 && archBefore) db().students[archIndex3] = archBefore;
          render();
          if (ui.drawerStudentId === archiveId) renderDrawer();
          toast("Not archived: " + errorText(err) + " " + (archiving ? archiving.name : "The student") + " is still active.", "err");
          break;
        }
        render();
        if (ui.drawerStudentId === archiveId) renderDrawer();
        toast((archiving ? archiving.name : "Student") + " archived. Their payments and receipts are still there.");
        break;
      }

      case "restore-student": {
        var restoreId = id;
        var restoring = T.getStudent(restoreId);
        var restoreIndex = db().students.findIndex(function (s) { return s.id === restoreId; });
        var restoreBefore = restoreIndex > -1 ? db().students[restoreIndex] : null;
        if (restoreBefore) {
          db().students[restoreIndex] = Object.assign({}, restoreBefore, { archived: false, archivedAt: null });
        }
        render();
        if (ui.drawerStudentId === restoreId) renderDrawer();
        try {
          var restoredRow = await TDStore.setArchived(restoreId, false);
          var restoreIndex2 = db().students.findIndex(function (s) { return s.id === restoreId; });
          if (restoreIndex2 > -1) db().students[restoreIndex2] = restoredRow;
        } catch (err) {
          var restoreIndex3 = db().students.findIndex(function (s) { return s.id === restoreId; });
          if (restoreIndex3 > -1 && restoreBefore) db().students[restoreIndex3] = restoreBefore;
          render();
          if (ui.drawerStudentId === restoreId) renderDrawer();
          toast("Not restored: " + errorText(err) + " " + (restoring ? restoring.name : "The student") + " is still archived.", "err");
          break;
        }
        render();
        if (ui.drawerStudentId === restoreId) renderDrawer();
        toast((restoring ? restoring.name : "Student") + " is active again.");
        break;
      }
      case "student-history": ui.drawerStudentId = id; renderDrawer(); break;
      case "close-drawer": ui.drawerStudentId = null; renderDrawer(); break;

      case "clear-filters":
        ui.search = ""; ui.classFilter = ""; ui.batchFilter = ""; ui.statusFilter = "";
        render();
        break;

      case "month-prev": ui.feeMonth = T.shiftMonth(ui.feeMonth, -1); render(); break;
      case "month-next": ui.feeMonth = T.clampMonth(T.shiftMonth(ui.feeMonth, 1)); render(); break;
      case "month-today": ui.feeMonth = T.currentMonthKey(); render(); break;

      case "record-payment": ui.modal = { type: "payment", id: id, month: ui.feeMonth }; renderModal(); break;
      case "quick-pay": quickPay(el); break;

      case "qr-upload": {
        var qrInput = document.getElementById("qr-input");
        if (qrInput) qrInput.click();
        break;
      }
      case "qr-remove":
        openModal({
          type: "confirm", kind: "qr-remove", danger: true,
          title: "Remove your QR code?",
          sub: "Reminders will stop having a picture to send",
          message: "The saved picture is deleted from your account. You can upload it again at any time.",
          confirmLabel: "Remove QR code"
        });
        break;
      case "confirm-qr-remove":
        closeModal();
        try {
          await saveQr("");
          toast("QR code removed.", "info");
        } catch (err) {
          toast(errorText(err), "err");
        }
        break;
      case "share-qr": shareQr(id); break;
      case "download-qr": downloadQr(); break;
      case "open-settings": closeModal(); navigate("settings"); break;
      case "receipt": ui.modal = { type: "receipt", id: id, month: month || ui.feeMonth }; renderModal(); break;

      case "remind-student": {
        // The reminder itself is a plain link now (see D.remindControl): this
        // button only appears for a student without a usable number.
        var student = T.getStudent(id);
        if (!student) break;
        if (student.phone && T.digitsOnly(student.phone).length >= 10) {
          // A page cached before that change can still send the old button.
          var overdue = T.overdueByStudent(ui.feeMonth).find(function (o) { return o.student.id === id; });
          var row = T.studentMonth(student, ui.feeMonth);
          var totalDue = row.remaining + (overdue ? overdue.amount : 0);
          window.location.href = D.whatsappLink(student, totalDue, ui.feeMonth, overdue ? overdue.amount : 0);
          break;
        }
        toast("Add a 10-digit phone number for " + student.name + " first.", "err");
        openModal({ type: "student", id: id });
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

      // Bulk reminders: the link is D.remindControl, so the browser makes the
      // WhatsApp handoff itself. All we do here is remember that this parent has
      // been opened, so the page comes back showing the next one.
      case "bulk-send": {
        var bulkStudent = T.getStudent(id);
        if (!bulkStudent) break;
        D.markBulkSent(ui.feeMonth, id, true);
        // One reminder toast at a time: walking a long list must not stack a
        // wall of them over the button he needs next.
        while (toastStack.firstChild) toastStack.removeChild(toastStack.firstChild);
        toast("Opened WhatsApp for " + bulkStudent.name + ". Send the message, then come back for the next one.");
        // After the tap has been handled, so the link is never torn out from
        // under the browser while it is following it.
        window.setTimeout(render, 0);
        break;
      }

      case "bulk-toggle": {
        D.markBulkSent(ui.feeMonth, id, el.getAttribute("data-sent") !== "1");
        render();
        break;
      }

      case "bulk-reset": {
        D.clearBulk(ui.feeMonth);
        render();
        toast("Reminder list cleared. Nothing was sent from here.", "info");
        break;
      }

      case "delete-payment": deletePayment(id); break;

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
        try {
          await TDStore.deleteStudent(sid);
        } catch (err) {
          closeModal();
          toast(errorText(err), "err");
          break;
        }
        db().students = db().students.filter(function (s) { return s.id !== sid; });
        db().payments = db().payments.filter(function (p) { return p.studentId !== sid; });
        if (ui.drawerStudentId === sid) ui.drawerStudentId = null;
        closeModal(); render();
        toast((student2 ? student2.name : "Student") + " removed.");
        break;
      }

      case "confirm-delete-payment": {
        var delId = id;
        var delList = db().payments;
        var delIndex = delList.findIndex(function (p) { return p.id === delId; });
        var delRemoved = delIndex > -1 ? delList.splice(delIndex, 1)[0] : null;
        closeModal(); render();
        try {
          await TDStore.deletePayment(delId);
        } catch (err) {
          if (delRemoved) db().payments.splice(Math.min(delIndex, db().payments.length), 0, delRemoved);
          render();
          toast("Payment not deleted: " + errorText(err) + " It is still recorded.", "err");
          break;
        }
        toast("Payment deleted.");
        break;
      }

      case "load-demo":
        openModal({
          type: "confirm", kind: "load-demo",
          title: "Load demo data?",
          sub: "22 fictional students and six months of fee records",
          message: "This fills your account with sample students so you can try the app. Real students you add yourself are never touched. You can remove this data from Settings whenever you like.",
          confirmLabel: "Load demo data"
        });
        break;

      case "purge-data": {
        var removeStudentCount = db().students.length;
        var removePaymentCount = db().payments.length;
        if (!removeStudentCount) break;
        openModal({
          type: "confirm", kind: "purge-data", danger: true,
          title: "Delete all " + T.plural(removeStudentCount, "student") + "?",
          sub: "Not just demo rows: everything on this account",
          message: "This deletes every student and every payment record on this account (" + removePaymentCount + " right now), whether they came from demo data or you typed them in. Settings and your login stay. You will be asked once more before anything is removed.",
          confirmLabel: "Continue"
        });
        break;
      }

      case "confirm-purge-data": {
        // Second, explicit confirm. Two dialogs, because this is the one button
        // that can take a teacher's whole register away.
        openModal({
          type: "confirm", kind: "confirm-purge-data", danger: true,
          title: "Delete everything?",
          sub: "This cannot be undone",
          message: "Last check. " + T.plural(db().students.length, "student") + " and " + T.plural(db().payments.length, "payment record") + " will be permanently deleted from this account. There is no undo and no backup unless you have downloaded one.",
          confirmLabel: "Yes, delete everything"
        });
        break;
      }

      case "confirm-confirm-purge-data": {
        closeModal();
        toast("Removing student data…", "info");
        try {
          var removed = await TDStore.clearStudentData();
          var empty = await TDStore.load();
          T.setDB(empty);
          T.applyTheme(empty.settings.theme);
          ui.feeMonth = T.currentMonthKey();
          ui.drawerStudentId = null;
          ui.showArchived = false;
          navigate("dashboard");
          toast("Removed " + T.plural(removed.students, "student") + " and " + T.plural(removed.payments, "payment record") + ".");
        } catch (err) {
          toast(errorText(err), "err");
        }
        break;
      }

      case "confirm-load-demo": {
        closeModal();
        toast("Loading demo data…", "info");
        try {
          var demo = await TDStore.loadDemo();
          T.setDB(demo);
          T.applyTheme(demo.settings.theme);
          ui.feeMonth = T.currentMonthKey();
          render();
          toast("Demo data loaded: " + demo.students.length + " students, " + demo.payments.length + " payments.");
        } catch (err) {
          toast(errorText(err), "err");
        }
        break;
      }

      case "sign-out": {
        openModal({
          type: "confirm", kind: "sign-out",
          title: "Sign out?",
          sub: window.TDCloud ? TDCloud.email() : "",
          message: "You can sign back in with your email and password. Nothing is deleted.",
          confirmLabel: "Sign out"
        });
        break;
      }

      case "confirm-sign-out": {
        closeModal();
        try { await TDCloud.signOut(); } catch (err) { /* already signed out */ }
        showSignIn();
        toast("Signed out.", "info");
        break;
      }

      case "send-reset-email": {
        var address = TDCloud.email();
        if (!address) break;
        try {
          await TDCloud.sendReset(address);
          toast("Reset link sent to " + address + ".", "ok");
        } catch (err) {
          toast(errorText(err), "err");
        }
        break;
      }

      case "privacy": openModal({ type: "privacy" }); break;

      case "delete-account":
        openModal({
          type: "confirm", kind: "delete-account", danger: true,
          title: "Delete your account?",
          sub: TDCloud.email(),
          message: "This deletes your login and every student and payment in this account, permanently. There is no undo. Download a backup first if you might want the records later.",
          confirmLabel: "Delete everything"
        });
        break;

      case "confirm-delete-account": {
        closeModal();
        toast("Deleting your account…", "info");
        try {
          await TDStore.deleteAccount();
          showSignIn();
          toast("Account deleted. Your data is gone.", "ok");
        } catch (err) {
          toast(errorText(err), "err");
        }
        break;
      }

      case "reload": appEl.innerHTML = bootMarkup(); document.documentElement.classList.add("boot-show"); start(); break;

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
        TDStore.saveSettings(db().settings).catch(function (err) { toast(errorText(err), "err"); });
        render();
        toast("Reminder message reset to the default.");
        break;
      }
      default: break;
    }
  });

  // The student form takes digits only: letters never land in the phone or fee
  // field, and anything pasted in is cleaned up before it is read.
  function digitsOnlyField(field, max) {
    var cleaned = String(field.value || "").replace(/\D/g, "").slice(0, max);
    if (cleaned !== field.value) field.value = cleaned;
  }

  document.addEventListener("beforeinput", function (event) {
    var field = event.target;
    if (!field || (field.id !== "f-phone" && field.id !== "f-fee")) return;
    if (event.data && event.data.length === 1 && /\D/.test(event.data)) event.preventDefault();
  });

  document.addEventListener("input", function (event) {
    var field = event.target;
    if (field && field.id === "f-phone") {
      digitsOnlyField(field, 10);
      syncPhoneState(field.form || field.closest("form"));
      return;
    }
    if (field && field.id === "f-fee") { digitsOnlyField(field, 7); return; }
    if (event.target && event.target.id === "student-search") {
      ui.search = event.target.value;
      var wrap = document.getElementById("students-table");
      if (wrap) wrap.innerHTML = P.studentsTable({ db: db(), ui: ui });
      var count = document.getElementById("students-count");
      if (count) {
        var shown = wrap ? wrap.querySelectorAll("tbody tr").length : 0;
        count.textContent = shown + " of " + T.plural(db().students.length, "student");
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
    if (el.getAttribute && el.getAttribute("data-month-jump") !== null && el.tagName === "SELECT") {
      ui.feeMonth = T.normaliseMonth(el.value, ui.feeMonth);
      render();
      return;
    }
    // The Fee Collection picker has two selects: a month whose value is a full
    // "YYYY-MM" key, and a year. Read them as they are instead of re-deriving
    // the number, and keep the result a valid key: "2026-01", never "2026-NaN".
    if (el.getAttribute && el.getAttribute("data-month-pick")) {
      var parts = T.normaliseMonth(ui.feeMonth).split("-");
      var which = el.getAttribute("data-month-pick");
      var picked = String(el.value || "");
      if (which === "month") {
        var mm = /^\d{4}-(\d{2})$/.test(picked) ? picked.slice(5) : (/^\d{1,2}$/.test(picked) ? T.normaliseMonth(parts[0] + "-" + picked).slice(5) : parts[1]);
        ui.feeMonth = T.normaliseMonth(parts[0] + "-" + mm, ui.feeMonth);
      }
      if (which === "year") {
        ui.feeMonth = T.normaliseMonth(/^\d{4}$/.test(picked) ? picked + "-" + parts[1] : ui.feeMonth, ui.feeMonth);
      }
      render();
      return;
    }
    if (el.id === "restore-input" && el.files && el.files[0]) {
      restoreFromFile(el.files[0]);
      return;
    }
    if (el.id === "qr-input") {
      qrPicked(el);
    }
  });

  document.addEventListener("submit", async function (event) {
    var form = event.target;
    if (!form || !form.id) return;
    if (form.id === "student-form") { event.preventDefault(); saveStudent(form); return; }
    if (form.id === "payment-form") { event.preventDefault(); savePayment(form); return; }
    if (form.id === "settings-form") {
      event.preventDefault();
      var data = new FormData(form);
      var next = {
        teacherName: String(data.get("teacherName") || "").trim(),
        centreName: String(data.get("centreName") || "").trim(),
        upiId: String(data.get("upiId") || "").trim(),
        reminderNote: String(data.get("reminderNote") || "").trim(),
        reminderTemplate: String(data.get("reminderTemplate") || "").trim() || D.DEFAULT_TEMPLATE,
        qrCode: db().settings.qrCode || "",
        theme: db().settings.theme
      };
      busy(form, "Saving…");
      try {
        var saved = await TDStore.saveSettings(next);
        db().settings = Object.assign({}, db().settings, saved);
        render();
        toast("Details saved. Receipts and reminders will use them.");
      } catch (err) {
        busy(form, "");
        toast(errorText(err), "err");
      }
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

  window.addEventListener("hashchange", syncFromLocation);
  window.addEventListener("popstate", syncFromLocation);

  /* ---------------- boot ---------------- */

  // The same boot screen index.html paints on first load, for the retry path.
  function bootMarkup() {
    return '<div class="boot" role="status" aria-live="polite">' +
      '<div class="boot-inner">' +
        '<div class="boot-mark" aria-hidden="true">' + icons.brand + "</div>" +
        '<div class="boot-line" aria-hidden="true"><span></span></div>' +
        '<p class="boot-label">Loading TuitionDesk…</p>' +
      "</div></div>";
  }

  // Fade the loading screen out instead of snapping it away, then drop it.
  function clearBoot() {
    var boot = document.getElementById("boot");
    if (!boot) return Promise.resolve();
    boot.classList.add("boot-out");
    document.documentElement.classList.remove("boot-show");
    return new Promise(function (resolve) {
      setTimeout(function () { if (boot.parentNode) boot.parentNode.removeChild(boot); resolve(); }, 160);
    });
  }

  /* ---------------- the month turning over ---------------- */

  // The fee month is never stored anywhere: it is worked out from the clock, so
  // opening the app on the first of a new month already lands on that month and
  // its Expected is computed without anyone touching anything. What this covers
  // is the app that is left open - a tab from last month, or one the phone
  // restores from the background days later - which has to move on by itself
  // instead of waiting for a reload or a tap on "This month".
  var liveMonth = T.currentMonthKey();

  function monthTick() {
    var now = T.currentMonthKey();
    if (now === liveMonth) return;
    var was = liveMonth;
    liveMonth = now;
    if (!signedIn()) return;
    // Only the month that has just ended follows the clock. A month picked by
    // hand from the picker is his to keep.
    var follow = ui.feeMonth === was;
    if (follow) ui.feeMonth = now;
    // Never redraw under an open form: the next render, when it closes, shows
    // the new month anyway.
    if (ui.modal) return;
    render();
    if (follow) toast(T.monthLabel(now) + " has started. Showing the new month.", "info");
  }

  function startMonthWatch() {
    liveMonth = T.currentMonthKey();
    window.setInterval(monthTick, 30000);
    // A background tab has its timers throttled, so the turn of the month is
    // also checked the moment the tab comes back.
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) monthTick();
    });
    window.addEventListener("focus", monthTick);
  }

  async function start() {
    try {
      var data = await TDStore.load();
      session.signedIn = true;
      T.setDB(data);
      var theme = data.settings.theme || TDCloud.localTheme() || "light";
      T.applyTheme(theme);
      // Keep the device copy in step with the account, so the sign-in screen
      // shows the same theme after signing out.
      TDCloud.rememberTheme(theme);
      var wanted = routeFromHash() || "dashboard";
      ui.route = wanted;
      ui.feeMonth = T.currentMonthKey();
      ui.search = "";
      ui.classFilter = "";
      ui.batchFilter = "";
      ui.statusFilter = "";
      ui.showArchived = false;
      ui.modal = null;
      ui.drawerStudentId = null;
      ui.navOpen = false;
      liveMonth = T.currentMonthKey();
      setUrl("replace", wanted);
      await clearBoot();
      render({ routeChange: true, scroll: 0 });
    } catch (err) {
      session.signedIn = false;
      if (err && err.status === 401) { showSignIn(); return; }
      clearBoot();
      appEl.innerHTML = '<div class="boot boot-err"><p><strong>Could not load your data.</strong></p>' +
        '<p class="small muted">' + T.esc(errorText(err)) + '</p>' +
        '<button class="btn btn-primary" type="button" data-action="reload">Try again</button></div>';
    }
  }

  function configMissing() {
    appEl.innerHTML = '<div class="boot boot-err"><p><strong>TuitionDesk is not connected yet.</strong></p>' +
      '<p class="small muted">Add your Supabase project URL and anon key to config.js, then reload this page.</p></div>';
  }

  // One fixed sentence for any link that cannot be used. The URL is
  // attacker-controlled, so its own words are never shown on this screen: a
  // link could otherwise put any message in front of a teacher on the login
  // page. It also means a stray "%" in the URL can never throw.
  var LINK_ERROR = "That link cannot be used. Sign in with your email and password, or ask for a new reset link.";

  function bootApp() {
    if (!window.TDCloud || !TDCloud.configured()) { configMissing(); return; }
    var link = TDCloud.absorbRedirect();
    if (link) {
      if (link.hasError) { TDAuth.startWithError(LINK_ERROR); return; }
      if (link.type === "recovery") {
        // Only a reset link opens a session, and it never replaces a session
        // that belongs to a different account on this device.
        TDCloud.startRecoveryFromUrl(link).then(function () {
          TDAuth.startWithRecovery();
        }).catch(function (err) {
          // Two refusals say why in words we wrote ourselves; anything else
          // gets the one fixed sentence.
          var known = err && (err.code === "session_conflict" || err.code === "check_failed");
          TDAuth.startWithError(known ? err.message : LINK_ERROR);
        });
        return;
      }
      if (link.type === "signup") {
        // A signup confirmation proves the address; the session it returns is
        // dropped, and the teacher signs in with the password they chose.
        TDCloud.confirmSignupFromUrl(link).then(function () {
          TDAuth.startWithNotice("Your email is confirmed. Sign in to continue.");
        }).catch(function () {
          TDAuth.startWithError(LINK_ERROR);
        });
        return;
      }
      TDAuth.startWithError(LINK_ERROR);
      return;
    }
    TDCloud.restoreSession().then(function (hasSession) {
      if (hasSession) start(); else showSignIn();
    });
  }

  window.TuitionDesk = {
    start: start,
    render: render,
    navigate: navigate,
    toast: toast,
    state: function () { return { db: db(), ui: ui }; }
  };

  startMonthWatch();
  bootApp();
})();
