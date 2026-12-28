/*
 * TuitionDesk — cloud: Supabase auth + data access, and the app-level store.
 *
 * Talks to Supabase's HTTP API directly (GoTrue for auth, PostgREST for data)
 * with fetch. No SDK, no build step: the whole app stays a static site.
 *
 * The anon key in config.js is a public key: it only identifies the project.
 * Row level security in the database is what stops one teacher from reading
 * another teacher's rows. The service-role key is never used in the browser.
 */
(function () {
  "use strict";

  var cfg = window.TD_CONFIG || {};
  var SESSION_KEY = "tuitiondesk.session.v1";
  var THEME_KEY = "tuitiondesk.theme.v1";

  var session = null;
  // A reset link holds its session in memory only: nothing from the link is
  // written to localStorage until the new password has actually been saved.
  var pendingOnly = false;

  function base() { return String(cfg.supabaseUrl || "").replace(/\/+$/, ""); }
  function anonKey() { return String(cfg.supabaseAnonKey || ""); }
  function configured() { return !!(base() && anonKey()); }

  function nowSeconds() { return Math.floor(Date.now() / 1000); }

  /* ---------------- session storage ---------------- */

  function readStored() {
    try {
      var raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.access_token || !parsed.refresh_token) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeStored(s) {
    try {
      if (s) window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else window.localStorage.removeItem(SESSION_KEY);
    } catch (err) { /* private mode: keep it in memory only */ }
  }

  // The ordinary path: memory and disk agree.
  function store(s) {
    session = s;
    pendingOnly = false;
    writeStored(s);
  }

  // A session opened from a reset link: memory only. Anything that later
  // updates it (fillUser, a token refresh) goes through sync(), so none of it
  // can reach the disk before the new password is saved.
  function holdPending(s) {
    session = s;
    pendingOnly = true;
  }

  // Called once, after updatePassword() has saved the new password: only now
  // may the recovery session be kept on this device.
  function savePending() {
    if (!pendingOnly) return false;
    pendingOnly = false;
    writeStored(session);
    return true;
  }

  function sync() {
    if (!pendingOnly) writeStored(session);
  }

  function normalise(data) {
    if (!data || !data.access_token) return null;
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || (nowSeconds() + (data.expires_in || 3600)),
      user: data.user || (session && session.user) || null
    };
  }

  /* ---------------- http ---------------- */

  function messageFrom(data, status) {
    var raw = data && (data.msg || data.message || data.error_description || data.error);
    if (typeof raw === "object" && raw) raw = raw.message || JSON.stringify(raw);
    var text = String(raw || ("Request failed (" + status + ")"));
    var map = {
      "Invalid login credentials": "That email or password is not right.",
      "Email not confirmed": "This email is not confirmed yet. Check your inbox for the confirmation link.",
      "User already registered": "An account with this email already exists. Try signing in instead.",
      "Signups not allowed for this instance": "New sign-ups are turned off for this project.",
      "Email rate limit exceeded": "Too many emails sent just now. Wait a few minutes and try again.",
      "Password should be at least 6 characters": "Use at least 8 characters for the password.",
      "Password should be at least 8 characters": "Use at least 8 characters for the password.",
      "New password should be different from the old password": "That is your current password. Pick a new one."
    };
    return map[text] || text;
  }

  async function authRequest(path, options) {
    var opts = options || {};
    var res = await fetch(base() + path, {
      method: opts.method || "POST",
      headers: Object.assign({
        "apikey": anonKey(),
        "Content-Type": "application/json"
      }, opts.headers || {}),
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    });
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (err) { data = { message: text }; }
    if (!res.ok) {
      var error = new Error(messageFrom(data, res.status));
      error.status = res.status;
      error.code = data && (data.error_code || data.code);
      error.raw = data;
      throw error;
    }
    return data;
  }

  // A password-reset link hands us tokens but no user object; fetch it once so
  // the app knows who is signed in. It is also the only honest test of whether
  // the account behind a stored session still exists: deleting the account
  // (here or on another device) leaves the old token sitting in localStorage,
  // and Supabase answers /auth/v1/user with 401/403 for it. Treat that as
  // signed out, so the app goes back to the sign-in screen instead of failing
  // on a database error.
  var sessionChecked = false;

  async function fillUser() {
    if (!session) return;
    if (session.user && sessionChecked) return;
    try {
      var me = await authRequest("/auth/v1/user", {
        method: "GET",
        headers: { "Authorization": "Bearer " + session.access_token }
      });
      if (me && me.id) {
        session.user = { id: me.id, email: me.email || "" };
        sync();
        sessionChecked = true;
      }
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        store(null);
        sessionChecked = false;
        throw sessionEnded();
      }
      /* a network blip: keep the session and let the next call decide */
    }
  }

  function sessionEnded() {
    var err = new Error("Your session has ended. Please sign in again.");
    err.status = 401;
    return err;
  }

  async function ensureFresh() {
    if (!session) session = readStored();
    if (!session) return null;
    if (session.expires_at && session.expires_at - 60 > nowSeconds()) {
      await fillUser();
      return session;
    }
    try {
      var data = await authRequest("/auth/v1/token?grant_type=refresh_token", {
        body: { refresh_token: session.refresh_token }
      });
      var next = normalise(data);
      if (!next) throw new Error("Could not refresh the session.");
      session = next;
      sync();
      await fillUser();
      return session;
    } catch (err) {
      store(null);
      return null;
    }
  }

  async function rest(path, options) {
    var opts = options || {};
    var current = await ensureFresh();
    if (!current) {
      var authError = new Error("Please sign in again.");
      authError.status = 401;
      throw authError;
    }
    var headers = {
      "apikey": anonKey(),
      "Authorization": "Bearer " + current.access_token,
      "Content-Type": "application/json"
    };
    if (opts.prefer) headers["Prefer"] = opts.prefer;
    var res = await fetch(base() + "/rest/v1" + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    });
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (err) { data = { message: text }; }

    if (res.status === 401) {
      store(null);
      var expired = new Error("Your session expired. Please sign in again.");
      expired.status = 401;
      throw expired;
    }
    if (!res.ok) {
      var error = new Error(messageFrom(data, res.status));
      error.status = res.status;
      error.code = data && data.code;
      error.raw = data;
      throw error;
    }
    return data;
  }

  /* ---------------- auth ---------------- */

  function user() { return session ? session.user : null; }
  function userId() { return session && session.user ? session.user.id : null; }
  function email() { return session && session.user ? session.user.email || "" : ""; }
  function hasSession() { return !!session; }

  async function restoreSession() {
    try {
      var current = await ensureFresh();
      return !!current;
    } catch (err) {
      // ensureFresh throws only when the account behind the stored token is
      // gone; the app then shows the sign-in screen.
      return false;
    }
  }

  async function signIn(emailAddress, password) {
    var data = await authRequest("/auth/v1/token?grant_type=password", {
      body: { email: emailAddress, password: password }
    });
    var next = normalise(data);
    if (!next) throw new Error("Could not sign in.");
    store(next);
    return next;
  }

  async function signUp(emailAddress, password) {
    var data = await authRequest("/auth/v1/signup", { body: { email: emailAddress, password: password } });
    // With email confirmation off, Supabase returns a session straight away.
    var next = normalise(data);
    if (next) store(next);
    return { session: next, needsConfirmation: !next, user: data && data.user ? data.user : null };
  }

  async function signOut() {
    try { await authRequest("/auth/v1/logout", { method: "POST", headers: { "Authorization": "Bearer " + (session ? session.access_token : "") } }); } catch (err) { /* already gone */ }
    store(null);
  }

  // Swap a token_hash link for a session, without keeping it yet: the caller
  // decides whether that session may be used on this device.
  async function verifyLink(tokenHash, type) {
    var data = await authRequest("/auth/v1/verify", {
      body: { token_hash: tokenHash, type: type || "recovery" }
    });
    var next = normalise(data);
    if (!next) throw new Error("That link has expired.");
    return next;
  }

  // Who a token belongs to. This is also the honest test of whether it still
  // works: a deleted account's token comes back 401.
  async function userForToken(accessToken) {
    var me = await authRequest("/auth/v1/user", {
      method: "GET",
      headers: { "Authorization": "Bearer " + accessToken }
    });
    if (!me || !me.id) throw new Error("That link has expired.");
    return { id: me.id, email: me.email || "" };
  }

  // Did the server itself say no? A network failure (no answer at all), a 429
  // or a 5xx means we could not ask, which is not the same thing as a
  // rejection, and must never be read as "nobody is signed in here".
  function serverRejected(err) {
    var status = err && err.status;
    return typeof status === "number" && status >= 400 && status < 500 && status !== 429;
  }

  function checkFailed() {
    var err = new Error("We could not check this device's sign-in. Check your connection and open the link again.");
    err.code = "check_failed";
    return err;
  }

  // Who is signed in on this device, as far as we can honestly tell.
  //   { state: "none" }             nothing stored, or the stored session is dead
  //   { state: "account", account } a session that works, refreshed if it had expired
  //   { state: "unknown" }          something is stored and we could not check it
  //
  // "Dead" means the server rejected the token itself (deleted account, revoked
  // session, used-up refresh token). "Unknown" means the request never got an
  // answer (offline, timeout, 5xx) and is treated as if someone is signed in.
  async function storedAccount() {
    var stored = readStored();
    if (!stored || !stored.access_token) return { state: "none" };
    try {
      return { state: "account", account: await userForToken(stored.access_token) };
    } catch (err) {
      if (!serverRejected(err)) return { state: "unknown" };
    }
    // The stored access token has expired. Ask the server for a new one: that
    // proves who is signed in here, and keeps them signed in.
    if (!stored.refresh_token) return { state: "unknown" };
    try {
      var data = await authRequest("/auth/v1/token?grant_type=refresh_token", {
        body: { refresh_token: stored.refresh_token }
      });
      var next = normalise(data);
      if (!next) return { state: "unknown" };
      var account = next.user && next.user.id
        ? { id: next.user.id, email: next.user.email || "" }
        : await userForToken(next.access_token);
      session = next;
      sessionChecked = true;
      sync();
      return { state: "account", account: account };
    } catch (err) {
      if (!serverRejected(err)) return { state: "unknown" };
      // The server rejected the refresh, so that session is over. Clear it and
      // let the link through: there is nobody here for it to replace.
      store(null);
      return { state: "none" };
    }
  }

  async function sendReset(emailAddress) {
    var redirect = window.location.origin + window.location.pathname;
    await authRequest("/auth/v1/recover", { body: { email: emailAddress, gotrue_meta_security: {}, redirect_to: redirect } });
  }

  async function updatePassword(password) {
    await ensureFresh();
    if (!session) throw new Error("Please sign in again.");
    await authRequest("/auth/v1/user", {
      method: "PUT",
      headers: { "Authorization": "Bearer " + session.access_token },
      body: { password: password }
    });
    // The password is saved, so the reset is finished: only now may this
    // session be kept on the device.
    savePending();
  }

  /* ---------------- recovery / confirmation links ---------------- */
  // Supabase sends people back with tokens in the URL hash, e.g.
  //   #access_token=...&refresh_token=...&type=recovery
  //   #token_hash=...&type=signup
  //
  // That URL is attacker-controlled: anyone can send a teacher a link carrying
  // their own tokens. So a link never signs anybody in by itself. A recovery
  // link may open a session for the account it names (and only that account);
  // a signup confirmation is proved and then dropped, and the person signs in
  // with the password they chose. Nothing here writes to storage: the caller
  // decides, once it knows which kind of link it has.
  function absorbRedirect() {
    var hash = String(window.location.hash || "");
    if (hash.indexOf("access_token=") === -1 && hash.indexOf("error_description=") === -1 && hash.indexOf("token_hash=") === -1) return null;
    var params = new URLSearchParams(hash.replace(/^#/, ""));
    var result = {
      type: String(params.get("type") || ""),
      hasError: params.has("error") || params.has("error_description"),
      tokenHash: String(params.get("token_hash") || ""),
      accessToken: String(params.get("access_token") || ""),
      refreshToken: String(params.get("refresh_token") || ""),
      expiresAt: Number(params.get("expires_at")) || 0
    };
    // Take the tokens out of the address bar and the history entry at once, so
    // they cannot be read back or shared by accident.
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch (err) { /* ignore */ }
    return result;
  }

  function sessionConflict(account) {
    var err = new Error("This device is already signed in as " + (account.email || "another account") +
      ". Sign out first, then open the reset link again.");
    err.code = "session_conflict";
    return err;
  }

  // A password-recovery link: the only URL that may open a session. It never
  // replaces a session that belongs to a different account.
  async function startRecoveryFromUrl(link) {
    var next = link.accessToken
      ? {
          access_token: link.accessToken,
          refresh_token: link.refreshToken,
          expires_at: link.expiresAt || (nowSeconds() + 3600)
        }
      : await verifyLink(link.tokenHash, "recovery");
    // Who the link is for. Asking the server also proves the token still works.
    var account = await userForToken(next.access_token);
    // Who is signed in on this device. A check we could not complete counts as
    // "someone is signed in": the link is refused rather than allowed to
    // replace a session we know nothing about.
    var device = await storedAccount();
    if (device.state === "unknown") throw checkFailed();
    if (device.state === "account" && device.account.id !== account.id) throw sessionConflict(device.account);
    next.user = account;
    // Memory only from here: nothing from this link reaches localStorage until
    // updatePassword() has saved the new password.
    holdPending(next);
    sessionChecked = true;
    return account;
  }

  // A signup confirmation link: prove the address, then forget the session it
  // hands back, so the person signs in with the password they just chose.
  async function confirmSignupFromUrl(link) {
    if (link.accessToken) { await userForToken(link.accessToken); return; }
    await verifyLink(link.tokenHash, "signup");
  }

  /* ---------------- theme (kept on this device only) ---------------- */
  function localTheme() {
    try { return window.localStorage.getItem(THEME_KEY) || ""; } catch (err) { return ""; }
  }
  function rememberTheme(theme) {
    try { window.localStorage.setItem(THEME_KEY, theme === "dark" ? "dark" : "light"); } catch (err) { /* ignore */ }
  }

  /* ================================================================
   * Store: the app's view of the data, backed by Postgres
   * ================================================================ */

  function studentFromRow(row) {
    return {
      id: row.id,
      name: row.name || "",
      className: row.class_name || "",
      batch: row.batch || "",
      parentName: row.parent_name || "",
      phone: row.phone || "",
      joinDate: row.join_date || "",
      createdAt: row.created_at || "",
      monthlyFee: Number(row.monthly_fee) || 0,
      archived: row.archived === true,
      archivedAt: row.archived_at || ""
    };
  }

  function studentToRow(student) {
    var row = {
      name: student.name,
      class_name: student.className || "",
      batch: student.batch || "",
      parent_name: student.parentName || "",
      phone: student.phone || "",
      join_date: student.joinDate || null,
      monthly_fee: Math.max(0, Math.round(Number(student.monthlyFee) || 0))
    };
    // Only send the archive flag when the caller is actually setting it, so an
    // ordinary edit never quietly brings an archived student back.
    if (typeof student.archived === "boolean") {
      row.archived = student.archived;
      row.archived_at = student.archivedAt || (student.archived ? new Date().toISOString() : null);
    }
    return row;
  }

  function paymentFromRow(row) {
    return {
      id: row.id,
      studentId: row.student_id,
      month: row.month,
      amount: Number(row.amount) || 0,
      date: row.paid_on || (row.month + "-01"),
      method: row.method || "Cash",
      note: row.note || ""
    };
  }

  function settingsFromRow(row) {
    var r = row || {};
    return {
      teacherName: r.teacher_name || "",
      centreName: r.centre_name || "",
      upiId: r.upi_id || "",
      qrCode: r.qr_code || "",
      reminderNote: r.reminder_note || "",
      reminderTemplate: r.reminder_template || "",
      theme: r.theme === "dark" ? "dark" : "light"
    };
  }

  function settingsToRow(settings) {
    return {
      teacher_name: settings.teacherName || "",
      centre_name: settings.centreName || "",
      upi_id: settings.upiId || "",
      qr_code: settings.qrCode || "",
      reminder_note: settings.reminderNote || "",
      reminder_template: settings.reminderTemplate || null,
      theme: settings.theme === "dark" ? "dark" : "light"
    };
  }

  var Store = {
    async load() {
      await ensureFresh();
      var uid = userId();
      if (!uid) throw new Error("Please sign in again.");
      var results = await Promise.all([
        rest("/students?select=*&owner_id=eq." + uid + "&order=name.asc"),
        rest("/payments?select=*&owner_id=eq." + uid + "&order=paid_on.asc"),
        rest("/profiles?select=*&id=eq." + uid)
      ]);
      var students = (results[0] || []).map(studentFromRow);
      var payments = (results[1] || []).map(paymentFromRow);
      var profileRow = (results[2] || [])[0];

      if (!profileRow) {
        // The signup trigger normally creates this; make one if it is missing.
        // If the insert is refused because the account itself is gone, sign out
        // rather than surfacing a foreign-key error to the teacher.
        try {
          var created = await rest("/profiles?select=*", {
            method: "POST",
            prefer: "return=representation",
            body: { id: uid }
          });
          profileRow = (created || [])[0] || {};
        } catch (err) {
          if (err && (err.status === 409 || err.status === 403 || err.status === 401)) {
            store(null);
            throw sessionEnded();
          }
          throw err;
        }
      }

      return {
        version: 2,
        settings: settingsFromRow(profileRow),
        students: students,
        payments: payments
      };
    },

    async addStudent(student) {
      var rows = await rest("/students?select=*", {
        method: "POST",
        prefer: "return=representation",
        body: studentToRow(student)
      });
      return studentFromRow((rows || [])[0] || {});
    },

    async updateStudent(id, student) {
      var rows = await rest("/students?id=eq." + encodeURIComponent(id) + "&select=*", {
        method: "PATCH",
        prefer: "return=representation",
        body: studentToRow(student)
      });
      return studentFromRow((rows || [])[0] || {});
    },

    async deleteStudent(id) {
      await rest("/students?id=eq." + encodeURIComponent(id), { method: "DELETE" });
    },

    // Archive (inactive) instead of deleting: the student drops out of billing
    // from this month on, and every past payment stays where it is.
    async setArchived(id, archived) {
      var rows = await rest("/students?id=eq." + encodeURIComponent(id) + "&select=*", {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          archived: !!archived,
          archived_at: archived ? new Date().toISOString() : null
        }
      });
      return studentFromRow((rows || [])[0] || {});
    },

    async addPayment(payment) {
      // The payments table only accepts a zero-padded "YYYY-MM" month
      // (payments_month_check). Catch a bad one here with a sentence the teacher
      // can act on instead of a raw Postgres error.
      var month = String((payment && payment.month) || "");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new Error("That fee month is not valid. Pick the month again and retry.");
      }
      var rows = await rest("/payments?select=*", {
        method: "POST",
        prefer: "return=representation",
        body: {
          student_id: payment.studentId,
          month: payment.month,
          amount: Math.max(1, Math.round(Number(payment.amount) || 0)),
          paid_on: payment.date || null,
          method: payment.method || "Cash",
          note: payment.note || ""
        }
      });
      return paymentFromRow((rows || [])[0] || {});
    },

    async deletePayment(id) {
      await rest("/payments?id=eq." + encodeURIComponent(id), { method: "DELETE" });
    },

    async saveSettings(settings) {
      var uid = userId();
      if (!uid) throw new Error("Please sign in again.");
      var body = settingsToRow(settings);
      body.id = uid;
      var rows = await rest("/profiles?select=*", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=representation",
        body: body
      });
      return settingsFromRow((rows || [])[0] || {});
    },

    async deleteAccount() {
      await rest("/rpc/delete_my_account", { method: "POST", body: {} });
      store(null);
    },

    async loadDemo() {
      await rest("/rpc/load_demo_data", { method: "POST", body: {} });
      return Store.load();
    },

    async clearStudentData() {
      var result = await rest("/rpc/clear_student_data", { method: "POST", body: {} });
      return {
        students: Number(result && result.students) || 0,
        payments: Number(result && result.payments) || 0
      };
    },

    // Restore a JSON backup into the signed-in account. New ids are minted by
    // the database, so payments are re-pointed at the students they belong to.
    async importBackup(payload) {
      var students = Array.isArray(payload && payload.students) ? payload.students : [];
      var payments = Array.isArray(payload && payload.payments) ? payload.payments : [];
      if (!students.length) throw new Error("That backup has no students in it.");

      var inserted = await rest("/students?select=*", {
        method: "POST",
        prefer: "return=representation",
        body: students.map(function (s) {
          return studentToRow({
            name: s.name, className: s.className, batch: s.batch, parentName: s.parentName,
            phone: s.phone, joinDate: s.joinDate, monthlyFee: s.monthlyFee,
            archived: !!s.archived, archivedAt: s.archivedAt || ""
          });
        })
      });

      var byName = {};
      (inserted || []).forEach(function (row) {
        byName[(row.name || "").trim().toLowerCase() + "|" + (row.class_name || "")] = row.id;
      });
      var byOldId = {};
      students.forEach(function (s) {
        var key = String(s.name || "").trim().toLowerCase() + "|" + (s.className || "");
        if (byName[key]) byOldId[s.id] = byName[key];
      });

      var rows = payments.map(function (p) {
        var newId = byOldId[p.studentId];
        if (!newId) return null;
        return {
          student_id: newId,
          month: p.month,
          amount: Math.max(1, Math.round(Number(p.amount) || 0)),
          paid_on: p.date || (p.month + "-01"),
          method: p.method || "Cash",
          note: p.note || ""
        };
      }).filter(Boolean);

      if (rows.length) {
        await rest("/payments", { method: "POST", prefer: "return=minimal", body: rows });
      }
      if (payload && payload.settings) {
        await Store.saveSettings(Object.assign({}, settingsFromRow(payload.settings), { theme: payload.settings.theme }));
      }
      return Store.load();
    }
  };

  window.TDCloud = {
    configured: configured,
    absorbRedirect: absorbRedirect,
    startRecoveryFromUrl: startRecoveryFromUrl,
    confirmSignupFromUrl: confirmSignupFromUrl,
    restoreSession: restoreSession,
    signIn: signIn,
    signUp: signUp,
    signOut: signOut,
    sendReset: sendReset,
    updatePassword: updatePassword,
    user: user,
    userId: userId,
    email: email,
    hasSession: hasSession,
    localTheme: localTheme,
    rememberTheme: rememberTheme
  };

  window.TDStore = Store;
})();
