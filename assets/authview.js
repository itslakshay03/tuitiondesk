/* TuitionDesk — sign in, sign up, password reset */
(function () {
  "use strict";

  var C = window.TDCloud;
  var esc = window.TD.esc;
  var icons = window.TD.icons;

  var appEl = document.getElementById("app");
  var mode = "signin";
  var busy = false;
  var notice = "";
  var errorText = "";

  function mark() {
    return '<div class="auth-mark" aria-hidden="true">' + window.TD.icons.brand + "</div>";
  }

  function shell(inner) {
    return '<div class="auth">' +
      '<div class="auth-card">' +
        '<div class="auth-brand">' + mark() +
          '<div><div class="auth-name">TuitionDesk</div><div class="auth-sub">Fee manager for tuition teachers</div></div>' +
        "</div>" +
        inner +
        '<p class="auth-foot">Your students and fees stay private to your account. Nobody else can see them. ' +
          '<button class="link-btn auth-foot-link" type="button" data-action="privacy">Privacy &amp; terms</button></p>' +
      "</div>" +
    "</div>";
  }

  function alerts() {
    var out = "";
    if (errorText) out += '<div class="auth-alert err" role="alert">' + icons.alert + "<span>" + esc(errorText) + "</span></div>";
    if (notice) out += '<div class="auth-alert info" role="status">' + icons.info + "<span>" + esc(notice) + "</span></div>";
    return out;
  }

  function field(id, label, type, value, extra) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + "</label>" +
      '<input class="input" id="' + id + '" name="' + id + '" type="' + type + '"' +
      (type === "email" ? ' inputmode="email" autocapitalize="none" autocomplete="off"' : "") +
      // new-password tells the browser not to drop a saved password in here.
      (type === "password" ? ' autocomplete="new-password"' : "") +
      ' value="' + esc(value || "") + '"' + (extra === "new-password" ? ' minlength="8"' : "") + " /></div>";
  }

  function button(label, extraClass) {
    return '<button class="btn btn-primary auth-submit' + (extraClass || "") + '" type="submit"' +
      (busy ? " disabled" : "") + ">" + (busy ? "Please wait…" : esc(label)) + "</button>";
  }

  function viewSignIn() {
    return shell(
      "<h1>Welcome back</h1>" +
      '<p class="auth-lead">Sign in to see your students and this month\'s fees.</p>' +
      alerts() +
      '<form id="auth-signin-form" autocomplete="off">' +
        field("signin-email", "Email", "email", "") +
        field("signin-password", "Password", "password", "") +
        button("Sign in") +
      "</form>" +
      '<div class="auth-links">' +
        '<button class="link-btn" type="button" data-auth="reset">Forgot password?</button>' +
        '<button class="link-btn" type="button" data-auth="signup">New here? Create an account</button>' +
      "</div>"
    );
  }

  function viewSignUp() {
    return shell(
      "<h1>Create your account</h1>" +
      '<p class="auth-lead">One account per teacher. Your data is yours alone.</p>' +
      alerts() +
      '<form id="auth-signup-form" autocomplete="off">' +
        field("signup-email", "Email", "email", "") +
        field("signup-password", "Password (at least 8 characters)", "password", "", "new-password") +
        field("signup-password2", "Confirm password", "password", "", "new-password") +
        button("Create account") +
      "</form>" +
      '<div class="auth-links">' +
        '<button class="link-btn" type="button" data-auth="signin">Already have an account? Sign in</button>' +
      "</div>"
    );
  }

  function viewReset() {
    return shell(
      "<h1>Reset your password</h1>" +
      '<p class="auth-lead">Enter your email and we will send you a reset link.</p>' +
      alerts() +
      '<form id="auth-reset-form" autocomplete="off">' +
        field("reset-email", "Email", "email", "") +
        button("Send reset link") +
      "</form>" +
      '<div class="auth-links"><button class="link-btn" type="button" data-auth="signin">Back to sign in</button></div>'
    );
  }

  function viewNewPassword() {
    var who = "";
    try { who = (window.TDCloud && window.TDCloud.email()) || ""; } catch (err) { who = ""; }
    return shell(
      "<h1>Set a new password</h1>" +
      '<p class="auth-lead">' + (who ? "Signed in as <strong>" + esc(who) + "</strong>. " : "") +
        "Choose a password you have not used here before.</p>" +
      alerts() +
      '<form id="auth-newpassword-form" autocomplete="off">' +
        field("newpass-1", "New password (at least 8 characters)", "password", "", "new-password") +
        field("newpass-2", "Confirm new password", "password", "", "new-password") +
        button("Save password") +
      "</form>"
    );
  }

  function viewCheckEmail(address) {
    return shell(
      "<h1>Check your email</h1>" +
      '<p class="auth-lead">We sent a link to <strong>' + esc(address) + "</strong>. Open it on this device to finish setting up.</p>" +
      alerts() +
      '<div class="auth-links"><button class="link-btn" type="button" data-auth="signin">Back to sign in</button></div>'
    );
  }

  // The theme is a device preference: sign-in, create account and the reset
  // screens use it too, instead of falling back to light.
  function applySavedTheme() {
    var saved = "";
    try { saved = (window.TDCloud && window.TDCloud.localTheme()) || ""; } catch (err) { saved = ""; }
    if (window.TD && window.TD.applyTheme) window.TD.applyTheme(saved || "light");
  }

  function render(nextMode) {
    if (nextMode) mode = nextMode;
    busy = false;
    applySavedTheme();
    if (mode === "signup") appEl.innerHTML = viewSignUp();
    else if (mode === "reset") appEl.innerHTML = viewReset();
    else if (mode === "newpassword") appEl.innerHTML = viewNewPassword();
    else if (mode === "checkemail") appEl.innerHTML = viewCheckEmail(pendingEmail);
    else { pendingEmail = ""; appEl.innerHTML = viewSignIn(); }
    guardAgainstAutofill();
    var first = appEl.querySelector("input");
    if (first && window.matchMedia("(min-width: 721px)").matches) {
      setTimeout(function () { try { first.focus(); } catch (err) {} }, 60);
    }
  }

  /* ---------------- nothing in the fields until they type ---------------- */

  var formTouched = false;
  var guardToken = 0;

  function clearFields() {
    var inputs = appEl.querySelectorAll("input");
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].value) inputs[i].value = "";
    }
  }

  // A browser can put the last saved email and password back into a freshly
  // rendered sign-in form, on its own, after sign out or on page load. The
  // fields belong empty until the person types, so anything that appears
  // without them is cleared. Typing switches this off for that form.
  function guardAgainstAutofill() {
    var token = ++guardToken;
    var stopAt = Date.now() + 10000;
    formTouched = false;
    (function tick() {
      if (token !== guardToken || formTouched) return;
      clearFields();
      if (Date.now() < stopAt) setTimeout(tick, 400);
    })();
  }

  ["input", "keydown", "paste"].forEach(function (name) {
    document.addEventListener(name, function (event) {
      var el = event.target;
      if (el && el.closest && el.closest(".auth")) formTouched = true;
    }, true);
  });

  window.addEventListener("pageshow", function () {
    if (appEl.querySelector(".auth")) guardAgainstAutofill();
  });

  var pendingEmail = "";

  function setBusy(value) {
    busy = value;
    var btn = appEl.querySelector(".auth-submit");
    if (btn) {
      btn.disabled = value;
      btn.textContent = value ? "Please wait…" : btn.getAttribute("data-label") || btn.textContent;
    }
  }

  function fail(err) {
    busy = false;
    errorText = (err && err.message) || "Something went wrong. Try again.";
    notice = "";
    render();
  }

  function startApp() {
    errorText = "";
    notice = "";
    busy = false;
    if (window.TuitionDesk && window.TuitionDesk.start) {
      window.TuitionDesk.start();
    } else {
      window.location.reload();
    }
  }

  document.addEventListener("click", function (event) {
    var el = event.target.closest("[data-auth]");
    if (!el) return;
    errorText = "";
    notice = "";
    render(el.getAttribute("data-auth"));
  });

  document.addEventListener("submit", async function (event) {
    var form = event.target;
    if (!form || !form.id || String(form.id).indexOf("auth-") !== 0) return;
    event.preventDefault();
    if (busy) return;

    var data = new FormData(form);
    busy = true;
    errorText = "";
    notice = "";
    var btn = form.querySelector(".auth-submit");
    if (btn) { btn.disabled = true; btn.textContent = "Please wait…"; }

    try {
      if (form.id === "auth-signin-form") {
        await C.signIn(String(data.get("signin-email") || "").trim(), String(data.get("signin-password") || ""));
        startApp();
        return;
      }

      if (form.id === "auth-signup-form") {
        var email = String(data.get("signup-email") || "").trim();
        var password = String(data.get("signup-password") || "");
        var confirm = String(data.get("signup-password2") || "");
        if (password.length < 8) throw new Error("Use at least 8 characters for the password.");
        if (password !== confirm) throw new Error("The two passwords do not match.");
        var result = await C.signUp(email, password);
        if (result.needsConfirmation) {
          pendingEmail = email;
          busy = false;
          mode = "checkemail";
          render("checkemail");
          return;
        }
        startApp();
        return;
      }

      if (form.id === "auth-reset-form") {
        var resetEmail = String(data.get("reset-email") || "").trim();
        if (!resetEmail) throw new Error("Enter the email you signed up with.");
        await C.sendReset(resetEmail);
        pendingEmail = resetEmail;
        busy = false;
        mode = "checkemail";
        notice = "If that email has an account, the reset link is on its way.";
        render("checkemail");
        return;
      }

      if (form.id === "auth-newpassword-form") {
        var next = String(data.get("newpass-1") || "");
        var next2 = String(data.get("newpass-2") || "");
        if (next.length < 8) throw new Error("Use at least 8 characters for the password.");
        if (next !== next2) throw new Error("The two passwords do not match.");
        await C.updatePassword(next);
        startApp();
        return;
      }
    } catch (err) {
      fail(err);
    }
  });

  window.TDAuth = {
    render: render,
    startWithRecovery: function () { busy = false; errorText = ""; notice = ""; render("newpassword"); },
    startWithError: function (message) { notice = ""; errorText = message; busy = false; render("signin"); },
    startWithNotice: function (message) { errorText = ""; notice = message; busy = false; render("signin"); }
  };
})();
