/* TuitionDesk — shell, dashboard and charts */
(function () {
  "use strict";

  var T = window.TD;
  var esc = T.esc, icons = T.icons;

  function accountEmail() { return window.TDCloud ? TDCloud.email() : ""; }

  var NAV = [
    { key: "dashboard", label: "Dashboard", icon: "dashboard" },
    { key: "students", label: "Students", icon: "students" },
    { key: "fees", label: "Fee Collection", icon: "fees" },
    { key: "reminders", label: "Reminders", icon: "reminders" },
    { key: "settings", label: "Settings", icon: "settings" }
  ];

  var TITLES = {
    dashboard: ["Dashboard", "Fees, collections and dues at a glance"],
    students: ["Students", "Add, edit and manage every student"],
    fees: ["Fee Collection", "Mark payments and track what is due"],
    reminders: ["Reminders", "Send a polite WhatsApp nudge in one tap"],
    settings: ["Settings", "Backup, restore and app preferences"]
  };

  /* ---------------- shell ---------------- */

  function sidebar(state) {
    var overdueCount = T.overdueByStudent(state.ui.feeMonth).length;
    var nav = NAV.map(function (item) {
      var active = state.ui.route === item.key ? " active" : "";
      var count = item.key === "reminders" && overdueCount
        ? '<span class="nav-count">' + overdueCount + "</span>" : "";
      return '<button class="nav-item' + active + '" data-nav="' + item.key + '" type="button">' +
        icons[item.icon] + "<span>" + item.label + "</span>" + count + "</button>";
    }).join("");

    return '<aside class="sidebar" id="sidebar" aria-label="Main navigation">' +
      '<div class="brand">' +
        '<div class="brand-mark">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M6 7h12"/><path d="M6 12h8"/><path d="M6 17h10"/></svg>' +
        "</div>" +
        '<div><div class="brand-name">TuitionDesk</div><div class="brand-sub">Fee manager</div></div>' +
      "</div>" +
      '<nav class="nav">' +
        '<div class="nav-label">Menu</div>' + nav +
      "</nav>" +
      '<div class="sidebar-foot">' +
        '<div class="side-note"><strong>' + esc(accountEmail() || "Signed in") + '</strong><br/>Only this account can see your students and fees.</div>' +
        '<button class="btn btn-sm btn-ghost side-signout" type="button" data-action="sign-out">Sign out</button>' +
      "</div>" +
    "</aside>";
  }

  // Every month that has something to show, newest first: from the first student
  // or payment on record (and never fewer than the six months the chart draws)
  // up to the month in view.
  function monthRange(selected) {
    var now = T.currentMonthKey();
    var first = now;
    var data = T.getDB() || {};
    (data.students || []).forEach(function (s) {
      var joined = String(s.joinDate || "").slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(joined) && joined < first) first = joined;
    });
    (data.payments || []).forEach(function (p) {
      if (/^\d{4}-\d{2}$/.test(String(p.month)) && p.month < first) first = p.month;
    });
    var sixBack = T.shiftMonth(now, -5);
    if (first > sixBack) first = sixBack;
    if (selected && selected < first) first = selected;
    var last = now;
    if (selected && selected > last) last = selected;
    var out = [];
    var month = first;
    var guard = 0;
    while (month <= last && guard < 120) {
      out.push(month);
      month = T.shiftMonth(month, 1);
      guard += 1;
    }
    return out.reverse();
  }

  // The dashboard's month: which month the cards, the donut and the payment list
  // are showing. It is the same ui.feeMonth the Fee Collection page uses, so a
  // payment recorded while November is in view is a November payment.
  function monthJump(state) {
    var month = T.normaliseMonth(state.ui.feeMonth);
    var now = T.currentMonthKey();
    var options = monthRange(month).map(function (m) {
      return '<option value="' + m + '"' + (m === month ? " selected" : "") + ">" + esc(T.monthLabel(m)) + "</option>";
    }).join("");
    return '<div class="month-jump">' +
      '<select class="select month-jump-select" data-month-jump aria-label="Month shown on the dashboard">' + options + "</select>" +
      (month === now ? "" : '<button class="btn btn-sm btn-ghost month-jump-now" type="button" data-action="month-today">This month</button>') +
    "</div>";
  }

  function topbar(state) {
    var t = TITLES[state.ui.route] || TITLES.dashboard;
    var theme = state.db.settings.theme === "dark" ? "light" : "dark";
    var themeIcon = theme === "dark" ? icons.moon : icons.sun;
    var themeLabel = theme === "dark" ? "Switch to dark mode" : "Switch to light mode";
    return '<header class="topbar">' +
      '<button class="btn btn-icon btn-ghost menu-btn" type="button" data-action="toggle-nav" aria-label="Open menu">' + icons.menu + "</button>" +
      '<div class="page-head"><h1 class="page-title">' + esc(t[0]) + '</h1><p class="page-sub">' + esc(t[1]) + "</p></div>" +
      (state.ui.route === "dashboard" ? monthJump(state) : "") +
      '<div class="topbar-actions">' +
        '<button class="btn btn-icon btn-ghost" type="button" data-action="toggle-theme" aria-label="' + themeLabel + '" title="' + themeLabel + '">' + themeIcon + "</button>" +
        '<button class="btn btn-primary" type="button" data-action="add-student">' + icons.plus + '<span class="hide-sm">Add student</span></button>' +
      "</div>" +
    "</header>";
  }

  function shell(state, content) {
    return sidebar(state) +
      '<div class="main">' + topbar(state) + '<main class="content" id="main">' + content + "</main></div>";
  }

  /* ---------------- charts ---------------- */

  function barChart(months) {
    var data = months.map(function (m) {
      var t = T.monthTotals(m);
      return { month: m, expected: t.expected, collected: t.collected };
    });
    var max = Math.max.apply(null, data.map(function (d) { return Math.max(d.expected, d.collected); }).concat([1]));
    var step = Math.pow(10, Math.floor(Math.log10(max || 1)));
    var top = Math.ceil(max / step) * step;
    if (top === max) top = max + step;
    var W = 620, H = 260, padL = 48, padR = 12, padT = 14, padB = 34;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var slot = plotW / data.length;
    var barW = Math.min(26, slot * 0.28);
    var gap = 6;

    var gridLines = "";
    var ticks = 4;
    for (var i = 0; i <= ticks; i++) {
      var value = (top / ticks) * i;
      var y = padT + plotH - (plotH * (value / top));
      gridLines += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '"/>' +
        '<text x="' + (padL - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end">' + T.moneyShort(value) + "</text>";
    }

    var bars = data.map(function (d, index) {
      var cx = padL + slot * index + slot / 2;
      var expH = Math.max(2, (d.collected === 0 && d.expected === 0) ? 0 : plotH * (d.expected / top));
      var colH = Math.max(d.collected > 0 ? 3 : 0, plotH * (d.collected / top));
      var baseY = padT + plotH;
      var isLast = index === data.length - 1;
      return '<g class="bar-group">' +
        '<title>' + esc(T.monthLabel(d.month)) + ": collected " + T.money(d.collected) + " of " + T.money(d.expected) + "</title>" +
        '<rect class="bar-expected" x="' + (cx - barW - gap / 2).toFixed(1) + '" y="' + (baseY - expH).toFixed(1) + '" width="' + barW + '" height="' + expH.toFixed(1) + '" rx="5"/>' +
        '<rect class="bar-collected" x="' + (cx + gap / 2).toFixed(1) + '" y="' + (baseY - colH).toFixed(1) + '" width="' + barW + '" height="' + colH.toFixed(1) + '" rx="5" opacity="' + (isLast ? 1 : 0.9) + '"/>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + esc(T.monthLabel(d.month, true)) + "</text>" +
      "</g>";
    }).join("");

    return '<svg class="chart-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Monthly fee collection for the last ' + data.length + ' months">' +
      '<defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="var(--accent)" stop-opacity="1"/>' +
        '<stop offset="100%" stop-color="var(--accent)" stop-opacity=".62"/>' +
      "</linearGradient></defs>" +
      '<g class="chart-grid">' + gridLines + "</g>" +
      '<g class="chart-axis">' + bars + "</g>" +
    "</svg>";
  }

  function donut(paid, pending) {
    var total = paid + pending;
    var ratio = total ? paid / total : 0;
    var R = 62, C = 2 * Math.PI * R;
    var size = 180, cx = size / 2, cy = size / 2;
    return '<svg class="chart-svg" viewBox="0 0 ' + size + " " + size + '" role="img" aria-label="Paid versus pending fees">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="var(--unpaid-soft)" stroke-width="20"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="var(--paid)" stroke-width="20" stroke-linecap="round" ' +
        'stroke-dasharray="' + (C * ratio).toFixed(2) + " " + C.toFixed(2) + '" transform="rotate(-90 ' + cx + " " + cy + ')"/>' +
      '<text class="donut-center-value" x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle">' + Math.round(ratio * 100) + "%</text>" +
      '<text class="donut-center-label" x="' + cx + '" y="' + (cy + 20) + '" text-anchor="middle">COLLECTED</text>' +
    "</svg>";
  }

  /* ---------------- dashboard ---------------- */

  function statCard(opts) {
    return '<article class="stat" style="--tint:' + opts.tint + ";--tone:" + opts.tone + '">' +
      '<div class="stat-top"><div class="stat-ico">' + icons[opts.icon] + '</div><div class="stat-label">' + esc(opts.label) + "</div></div>" +
      '<div class="stat-value' + (opts.small ? " sm" : "") + '">' + opts.value + "</div>" +
      (opts.foot ? '<div class="stat-foot">' + opts.foot + "</div>" : "") +
    "</article>";
  }

  function emptyDashboard(state) {
    return '<section class="card welcome">' +
      '<div class="welcome-body">' +
        '<div class="welcome-mark">' + icons.users + "</div>" +
        "<h2>Your register is empty</h2>" +
        "<p>Add your first student and this page fills up: this month's fees, what is collected, what is pending, and six months of collection history.</p>" +
        '<div class="row">' +
          '<button class="btn btn-primary" type="button" data-action="add-student">' + icons.plus + "Add your first student</button>" +
          '<button class="btn" type="button" data-action="load-demo">' + icons.refresh + "Try it with demo data</button>" +
        "</div>" +
        '<p class="small muted">Demo data is 22 fictional students with six months of fee records. Remove it whenever you like.</p>' +
      "</div>" +
      '<div class="welcome-side">' +
        '<div class="welcome-point">' + icons.check + "<div><strong>Private by default</strong><p>Only your account can see your students, fees and receipts.</p></div></div>" +
        '<div class="welcome-point">' + icons.eye + "<div><strong>Same data on every device</strong><p>Phone, laptop or the centre computer: sign in and it is all there.</p></div></div>" +
        '<div class="welcome-point">' + icons.whatsapp + "<div><strong>Reminders in one tap</strong><p>WhatsApp messages are written for you, and you press send.</p></div></div>" +
      "</div>" +
    "</section>";
  }

  function viewDashboard(state) {
    if (!state.db.students.length) return emptyDashboard(state);
    var month = state.ui.feeMonth;
    var totals = T.monthTotals(month);
    var prev = T.monthTotals(T.shiftMonth(month, -1));
    var students = T.activeStudents().length;
    var archivedCount = T.archivedStudents().length;
    var delta = prev.collected ? Math.round(((totals.collected - prev.collected) / prev.collected) * 100) : 0;
    var overdue = T.overdueByStudent(month);
    var overdueAmount = overdue.reduce(function (s, o) { return s + o.amount; }, 0);
    var recent = T.recentPayments(6, month);
    var months = T.lastMonths(month, 6);

    var cards = [
      statCard({
        label: "Students billed", icon: "users", tint: "var(--accent-soft)", tone: "var(--accent)",
        value: totals.count, foot: '<span class="muted">' + esc(T.monthLabel(month)) + (archivedCount ? " · " + archivedCount + " archived" : "") + "</span>"
      }),
      statCard({
        label: "Expected", icon: "wallet", tint: "var(--info-soft)", tone: "var(--info)",
        value: T.money(totals.expected), small: true, foot: '<span class="muted">' + esc(T.monthLabel(month)) + " total fees</span>"
      }),
      statCard({
        label: "Collected", icon: "trend", tint: "var(--paid-soft)", tone: "var(--paid)",
        value: T.money(totals.collected), small: true,
        foot: delta === 0 ? '<span class="muted">same as last month</span>' :
          '<span class="' + (delta > 0 ? "up" : "down") + '">' + (delta > 0 ? "▲ " : "▼ ") + Math.abs(delta) + "%</span><span class=\"muted\">vs last month</span>"
      }),
      statCard({
        label: "Pending", icon: "clock", tint: "var(--unpaid-soft)", tone: "var(--unpaid)",
        value: T.money(totals.pending), small: true,
        foot: '<span class="muted">' + (totals.partial + totals.unpaid) + " students with dues</span>"
      }),
      statCard({
        label: "Paid / unpaid students", icon: "check", tint: "var(--paid-soft)", tone: "var(--paid)",
        value: totals.paid + " <span class=\"muted\" style=\"font-weight:600\">/</span> " + (totals.partial + totals.unpaid),
        foot: '<span class="muted">' + totals.partial + " partially paid</span>"
      }),
      statCard({
        label: "Collection rate", icon: "fees", tint: "var(--accent-soft)", tone: "var(--accent)",
        value: totals.percent + "%",
        foot: '<div class="progress" style="width:100%"><span style="width:' + totals.percent + '%"></span></div>'
      })
    ].join("");

    var recentList = recent.length ? recent.map(function (p) {
      var student = T.getStudent(p.studentId);
      return '<div class="list-row">' +
        '<div class="avatar">' + esc(T.initials(student ? student.name : "?")) + "</div>" +
        '<div class="grow"><div class="person-name">' + esc(student ? student.name : "Removed student") + "</div>" +
        '<div class="when">' + esc(T.fmtDate(p.date)) + " · " + esc(p.method) + " · " + esc(T.monthLabel(p.month, true)) + (student && student.archived ? " · archived" : "") + "</div></div>" +
        '<div class="amount">' + T.money(p.amount) + "</div>" +
      "</div>";
    }).join("") : '<div class="empty">' + icons.receipt + "<strong>No payments in " + esc(T.monthLabel(month)) + "</strong><p>Record a payment from the Fee Collection page and it will show up here.</p></div>";

    var overdueList = overdue.length ? overdue.slice(0, 5).map(function (o) {
      return '<div class="list-row">' +
        '<div class="avatar">' + esc(T.initials(o.student.name)) + "</div>" +
        '<div class="grow"><div class="person-name">' + esc(o.student.name) + "</div>" +
        '<div class="when">' + o.months.length + " month" + (o.months.length > 1 ? "s" : "") + " pending</div></div>" +
        '<div class="amount" style="color:var(--unpaid)">' + T.money(o.amount) + "</div>" +
        window.TDDetail.remindControl(o.student, T.studentMonth(o.student, month).remaining + o.amount, month, o.amount, { small: true, title: "Send WhatsApp reminder" }) +
      "</div>";
    }).join("") : '<div class="empty">' + icons.check + "<strong>Nothing overdue</strong><p>Every earlier month is fully collected. Nice work.</p></div>";

    return '<section class="stats">' + cards + "</section>" +

      '<section class="charts">' +
        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Monthly fee collection</div><div class="card-sub">Collected against expected, last 6 months</div></div></div>' +
          '<div class="chart-wrap">' + barChart(months) + "</div>" +
          '<div class="chart-legend" style="padding:0 20px 16px">' +
            '<span class="legend-item"><span class="legend-dot"></span>Collected</span>' +
            '<span class="legend-item"><span class="legend-dot expected"></span>Expected</span>' +
          "</div>" +
        "</article>" +
        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Paid vs pending</div><div class="card-sub">' + esc(T.monthLabel(month)) + "</div></div></div>" +
          '<div style="padding:10px 18px 4px;max-width:260px;margin:0 auto">' + donut(totals.collected, totals.pending) + "</div>" +
          '<div class="list" style="padding:6px 14px 14px">' +
            '<div class="list-row"><span class="badge paid">Paid</span><div class="grow"></div><div class="amount">' + T.money(totals.collected) + "</div></div>" +
            '<div class="list-row"><span class="badge unpaid">Pending</span><div class="grow"></div><div class="amount">' + T.money(totals.pending) + "</div></div>" +
          "</div>" +
        "</article>" +
      "</section>" +

      '<section class="split">' +
        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Recent payments</div><div class="card-sub">Latest six entries in ' + esc(T.monthLabel(month)) + "</div></div>" +
            '<div class="card-tools"><button class="btn btn-sm btn-ghost" type="button" data-nav="fees">View all</button></div></div>' +
          '<div class="list">' + recentList + "</div>" +
        "</article>" +
        '<article class="card">' +
          '<div class="card-head"><div><div class="card-title">Overdue</div><div class="card-sub">' + (overdue.length ? T.money(overdueAmount) + " across " + overdue.length + " students" : "All clear") + "</div></div>" +
            '<div class="card-tools"><button class="btn btn-sm btn-ghost" type="button" data-nav="reminders">Remind</button></div></div>' +
          '<div class="list">' + overdueList + "</div>" +
        "</article>" +
      "</section>";
  }

  window.TDViews = {
    NAV: NAV,
    shell: shell,
    sidebar: sidebar,
    topbar: topbar,
    viewDashboard: viewDashboard,
    barChart: barChart,
    donut: donut,
    statCard: statCard
  };
})();
