#!/usr/bin/env node
/*
 * TuitionDesk security regression suite.
 *
 * Runs in CI on every push (see .github/workflows/security.yml) and locally
 * with `node tests/security.js`. No dependencies, no network, no database: the
 * app's own files are loaded into a fake browser and driven through the
 * attacks that were fixed on 2026-12-28, so a later change cannot quietly
 * bring one of them back.
 *
 *   A. CSV export  (assets/core.js)
 *      A cell a teacher typed cannot become a live formula in Excel or Sheets.
 *
 *   B. Links and sessions  (assets/cloud.js)
 *      A URL can never sign anyone in. A password-reset link may open a
 *      session for its own account only, never replace a session that belongs
 *      to someone else, and never touches localStorage before the new
 *      password is saved.
 *
 *   C. What the page loads  (index.html, config.js, assets/*)
 *      Nothing comes from a third-party origin, the CSP still allows only this
 *      site's own scripts plus the one inline script whose hash it pins, and
 *      no secret key is in the browser bundle.
 *
 * Every check prints PASS or FAIL with what it actually observed. Any failure
 * exits 1, which fails the build.
 */

const fs = require("fs");
const vm = require("vm");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass });
  console.log((pass ? "PASS  " : "FAIL  ") + name + (detail === undefined || detail === "" ? "" : "  :: " + detail));
}
function section(title) {
  console.log("\n--- " + title + " ---");
}

/* ====================================================================== *
 * A. CSV export: no cell may start a formula
 * ====================================================================== */

function loadCore() {
  const store = new Map();
  const win = {
    TDCloud: null,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  const sandbox = { window: win, document: { addEventListener() {} }, console, setTimeout, Date, Math, JSON };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read("assets/core.js"), sandbox, { filename: "core.js" });
  return win.TD;
}

function csvChecks() {
  section("A. CSV export (assets/core.js)");
  const TD = loadCore();
  if (!TD || typeof TD.toCSV !== "function") {
    check("A: core.js exposes toCSV", false, "missing");
    return;
  }
  // A teacher types a student's name and note; the export must not hand a
  // spreadsheet a live formula. Numbers a teacher entered stay numbers.
  const csv = TD.toCSV([
    ["Student", "Note"],
    ['=HYPERLINK("http://evil","x")', "+91 98765 43210"],
    ["-5", "@SUM(A1)"],
    ["\ttabbed", "\rcr"],
    ["Aarav, Sharma", 'said "hi"'],
    ["-500", "@cmd"],
    [-500, 42],
  ]);
  const lines = csv.split("\r\n");

  check("A1 a cell starting '=' is neutralised", lines[1].includes("\"'=HYPERLINK"), lines[1]);
  check("A2 a cell starting '+' is neutralised", lines[1].includes("'+91 98765 43210"), lines[1]);
  check("A3 a cell starting '-' is neutralised", lines[2].startsWith("'-5,"), lines[2]);
  check("A4 a cell starting '@' is neutralised", lines[2].includes("'@SUM(A1)"), lines[2]);
  check("A5 a cell starting with a tab is neutralised", lines[3].startsWith("'\t"), JSON.stringify(lines[3]));
  check("A6 a cell starting with CR is neutralised and quoted", lines[3].includes("\"'\rcr\""), JSON.stringify(lines[3]));
  check("A7 a comma cell is still quoted", lines[4].includes("\"Aarav, Sharma\""), lines[4]);
  check("A8 a quote cell is still doubled", lines[4].includes("\"said \"\"hi\"\"\""), lines[4]);
  check("A9 a text '-500' is neutralised", lines[5].startsWith("'-500,"), lines[5]);
  check("A10 a real number -500 stays a number", lines[6] === "-500,42", lines[6]);
  check("A11 the header is untouched", lines[0] === "Student,Note", lines[0]);
}

/* ====================================================================== *
 * A2. Student options: canonical lists plus preserved legacy values
 * ====================================================================== */

function studentOptionChecks() {
  section("A2. Student class and batch options (assets/core.js)");
  const TD = loadCore();
  check("A2a canonical class choices are 9–12", JSON.stringify(TD.CLASS_OPTIONS) === JSON.stringify(["Class 9", "Class 10", "Class 11", "Class 12"]), JSON.stringify(TD.CLASS_OPTIONS));
  check("A2b canonical batch choices are A–C", JSON.stringify(TD.BATCH_OPTIONS) === JSON.stringify(["Batch A", "Batch B", "Batch C"]), JSON.stringify(TD.BATCH_OPTIONS));

  TD.setDB({ students: [
    { id: "new", name: "New", className: "Class 10", batch: "Batch B" },
    { id: "old", name: "Old", className: "Class 7", batch: "Batch D" },
    { id: "archived", name: "Archived", className: "Class 6", batch: "Batch Z", archived: true },
  ], payments: [] });
  check("A2c active filters list canonical choices and retain legacy values", JSON.stringify(TD.classList()) === JSON.stringify(["Class 9", "Class 10", "Class 11", "Class 12", "Class 7"]) && JSON.stringify(TD.batchList()) === JSON.stringify(["Batch A", "Batch B", "Batch C", "Batch D"]), JSON.stringify({ classes: TD.classList(), batches: TD.batchList() }));
  const normalized = TD.normalise({ students: [{ id: "old", name: "Old", className: "Class 7", batch: "Batch D" }] });
  check("A2d backup normalization preserves an out-of-list class and batch", normalized.students[0].className === "Class 7" && normalized.students[0].batch === "Batch D", JSON.stringify(normalized.students[0]));
  TD.ui.showArchived = true;
  check("A2e archived legacy values remain available when archived students are shown", TD.classList().includes("Class 6") && TD.batchList().includes("Batch Z"), JSON.stringify({ classes: TD.classList(), batches: TD.batchList() }));

  const supported = new Set(["Class 9", "Class 10", "Class 11", "Class 12"]);
  const schemaFunction = read("schema.sql").match(/create or replace function public\.load_demo_data\(\)([\s\S]*?)\$fn\$;/i);
  const schemaClasses = schemaFunction ? [...schemaFunction[1].matchAll(/'Class \d+'/g)].map((m) => m[0].slice(1, -1)) : [];
  check("A2f server demo seed has 22 students, all in Classes 9–12", schemaClasses.length === 22 && schemaClasses.every((c) => supported.has(c)), JSON.stringify(schemaClasses));

  const migrationFunction = read("migrations/2026-12-29-demo-classes-9-12.sql").match(/create or replace function public\.load_demo_data\(\)([\s\S]*?)\$fn\$;/i);
  const migrationClasses = migrationFunction ? [...migrationFunction[1].matchAll(/'Class \d+'/g)].map((m) => m[0].slice(1, -1)) : [];
  check("A2g live demo migration matches the supported class range", migrationClasses.length === 22 && migrationClasses.every((c) => supported.has(c)) && JSON.stringify(migrationClasses) === JSON.stringify(schemaClasses), JSON.stringify(migrationClasses));

  const assetSeed = read("assets/data.js").match(/var STUDENTS = \[([\s\S]*?)\n  \];/);
  const assetClasses = assetSeed ? [...assetSeed[1].matchAll(/"Class \d+"/g)].map((m) => m[0].slice(1, -1)) : [];
  check("A2h client demo seed has 22 students, all in Classes 9–12", assetClasses.length === 22 && assetClasses.every((c) => supported.has(c)), JSON.stringify(assetClasses));
}

/* ====================================================================== *
 * B. Links and sessions: a fake Supabase and a fake localStorage
 * ====================================================================== */

const SESSION_KEY = "tuitiondesk.session.v1";
const USERS = {
  A: { id: "user-A", email: "a@example.test" },
  B: { id: "user-B", email: "b@example.test" },
};

// cloud.js talks to fetch the way a browser does: it reads res.ok and
// res.text(). The fake answers the same way.
function reply(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined || body === null ? "" : JSON.stringify(body)),
  };
}

// routes: fake behaviour per request, e.g. { "refresh:A_RT": "reject" }.
// "reject" is the network layer failing (fetch throws), "e500" is an upstream
// 500, anything else is a normal answer.
function makeFetch(routes) {
  const calls = [];
  async function fetchImpl(url, init) {
    url = String(url);
    const p = url.replace("https://proj.supabase.co", "");
    const method = (init && init.method) || "GET";
    const auth = init && init.headers && init.headers.Authorization;
    const token = auth ? String(auth).replace("Bearer ", "") : "";
    let body = null;
    try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
    calls.push({ method, path: p, token, body });

    const behave = (name, fallback) => {
      const b = routes[name] === undefined ? "ok" : routes[name];
      if (b === "reject") throw new TypeError("Failed to fetch");
      if (b === "e500") return reply(500, { message: "upstream error" });
      if (b && typeof b === "object") return reply(b.status, b.body);
      return fallback();
    };

    if (p.startsWith("/auth/v1/user") && method === "GET") {
      return behave("getUser:" + token, () => {
        if (token === "A_AT" || token === "A_AT2") return reply(200, USERS.A);
        if (token === "B_AT") return reply(200, USERS.B);
        if (token === "A_AT_EXPIRED") return reply(401, { message: "invalid JWT: token is expired" });
        return reply(401, { message: "invalid JWT" });
      });
    }
    if (p.startsWith("/auth/v1/user") && method === "PUT") {
      return behave("putPassword", () => reply(200, { id: "user-A" }));
    }
    if (p.indexOf("grant_type=refresh_token") > -1) {
      const rt = body && body.refresh_token;
      return behave("refresh:" + rt, () => {
        if (rt === "A_RT") return reply(200, { access_token: "A_AT2", refresh_token: "A_RT2", expires_in: 3600, user: USERS.A });
        if (rt === "B_RT") return reply(200, { access_token: "B_AT2", refresh_token: "B_RT2", expires_in: 3600, user: USERS.B });
        return reply(400, { error: "invalid_grant", error_description: "Invalid Refresh Token: Refresh Token Not Found" });
      });
    }
    if (p.indexOf("grant_type=password") > -1) {
      return behave("signin", () => {
        if (body && body.email === "a@example.test" && body.password === "rightpass") {
          return reply(200, { access_token: "A_AT", refresh_token: "A_RT", expires_in: 3600, user: USERS.A });
        }
        return reply(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
      });
    }
    if (p === "/auth/v1/signup") {
      return behave("signup", () => reply(200, { id: "user-C", email: body && body.email }));
    }
    if (p === "/auth/v1/verify") {
      return behave("verify", () => {
        if (body && body.token_hash === "B_HASH") {
          return reply(200, { access_token: "B_AT", refresh_token: "B_RT", expires_in: 3600, user: USERS.B });
        }
        return reply(403, { message: "Token has expired or is invalid" });
      });
    }
    if (p === "/auth/v1/logout") return behave("logout", () => reply(204, null));
    if (p === "/auth/v1/recover") return behave("recover", () => reply(200, {}));
    if (p.startsWith("/rest/v1")) return behave("rest", () => reply(200, []));
    return reply(404, { message: "no route " + p });
  }
  fetchImpl.calls = calls;
  return fetchImpl;
}

function makeEnv(opts) {
  const o = opts || {};
  const store = o.storage || new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const win = {
    TD_CONFIG: { supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" },
    location: { hash: o.hash || "", pathname: "/tuitiondesk/", search: "", origin: "https://site.test" },
    history: { replaceState() { win.location.hash = ""; } },
    localStorage,
  };
  const fetchImpl = makeFetch(o.routes || {});
  const ctx = {
    window: win, fetch: fetchImpl, URLSearchParams, console, Date, JSON, Math, Error, Promise,
    Object, String, Number, Array, Boolean, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(read("assets/cloud.js"), ctx, { filename: "cloud.js" });
  return { win, store, fetch: fetchImpl, C: win.TDCloud };
}

function stored(store) {
  const raw = store.get(SESSION_KEY);
  if (!raw) return null;
  const s = JSON.parse(raw);
  return { user: s.user && s.user.id, access: s.access_token, refresh: s.refresh_token };
}

const past = () => Math.floor(Date.now() / 1000) - 3600;
const future = () => Math.floor(Date.now() / 1000) + 3600;
const link = (extra) => Object.assign({ type: "recovery", accessToken: "B_AT", refreshToken: "B_RT", expiresAt: future() }, extra || {});

async function outcomeOf(fn) {
  try { await fn(); return "ALLOWED"; } catch (e) { return "REFUSED:" + (e.code || e.message); }
}

async function linkChecks() {
  section("B. Links and sessions (assets/cloud.js)");

  // A scenario that throws - a renamed function, a broken fake, a promise that
  // rejects where it should be handled - is one failed check, not a crashed
  // run, so CI says exactly which scenario broke.
  const LABELS = { 1: "a", 2: "b", 3: "b2", 4: "b3", 5: "a2", 6: "c", 7: "c2", 8: "c3", 9: "d", 10: "d2", 11: "e", 12: "f", 13: "g" };
  async function group(n, fn) {
    try { await fn(); }
    catch (e) { check("B/" + LABELS[n] + ": the scenario ran without throwing", false, e && e.message); }
  }

  // (a) Signed in as A with an expired access token, open B's reset link.
  await group(1, async () => {
    const st = new Map();
    st.set(SESSION_KEY, JSON.stringify({ access_token: "A_AT_EXPIRED", refresh_token: "A_RT", expires_at: past(), user: null }));
    const env = makeEnv({ storage: st });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link()));
    const s = stored(st);
    check("B1 another account's reset link is refused while A is signed in", outcome === "REFUSED:session_conflict", outcome);
    check("B2 storage still holds A (refreshed), not B", !!s && s.user === "user-A", JSON.stringify(s));
    check("B3 in-memory session is still A", env.C.user() && env.C.user().id === "user-A", JSON.stringify(env.C.user()));
    const env2 = makeEnv({ storage: st });
    const has = await env2.C.restoreSession();
    check("B4 a reload lands signed in as A", has === true && env2.C.user().id === "user-A", "hasSession=" + has);
  });

  // (b) Same, but the device check cannot reach the server at all.
  await group(2, async () => {
    const st = new Map();
    const before = JSON.stringify({ access_token: "A_AT_EXPIRED", refresh_token: "A_RT", expires_at: past(), user: null });
    st.set(SESSION_KEY, before);
    const env = makeEnv({ storage: st, routes: { "getUser:A_AT_EXPIRED": "reject", "refresh:A_RT": "reject" } });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link()));
    check("B5 network failure while checking the device -> link refused", outcome === "REFUSED:check_failed", outcome);
    check("B6 storage byte-identical (nothing written)", st.get(SESSION_KEY) === before, st.get(SESSION_KEY) ? "present" : "empty");
    check("B7 no B session in memory", !env.C.user(), JSON.stringify(env.C.user()));
  });

  // (b2) Server error on the refresh: also "could not check", not "nobody here".
  await group(3, async () => {
    const st = new Map();
    st.set(SESSION_KEY, JSON.stringify({ access_token: "A_AT_EXPIRED", refresh_token: "A_RT", expires_at: past(), user: null }));
    const before = st.get(SESSION_KEY);
    const env = makeEnv({ storage: st, routes: { "refresh:A_RT": "e500" } });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link()));
    check("B8 server error on refresh -> link refused", outcome === "REFUSED:check_failed", outcome);
    check("B9 storage untouched", st.get(SESSION_KEY) === before, "ok");
  });

  // (b3) The link's own token cannot be verified.
  await group(4, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st, routes: { "getUser:B_AT": "reject" } });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link()));
    check("B10 an unverifiable link token is refused", outcome !== "ALLOWED", outcome);
    check("B11 nothing stored", st.size === 0, "keys=" + st.size);
  });

  // (a2) The stored session is genuinely dead: the link is allowed, and the
  // dead session is cleared without B being written yet.
  await group(5, async () => {
    const st = new Map();
    st.set(SESSION_KEY, JSON.stringify({ access_token: "A_AT_EXPIRED", refresh_token: "A_DEAD_RT", expires_at: past(), user: null }));
    const env = makeEnv({ storage: st });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link()));
    check("B12 a dead stored session does not block the link", outcome === "ALLOWED", outcome);
    check("B13 dead session cleared, B not written yet", st.size === 0, "keys=" + st.size);
    check("B14 B is the in-memory session", env.C.user() && env.C.user().id === "user-B", JSON.stringify(env.C.user()));
  });

  // (c) Logged out: open the link, then close the page.
  await group(6, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st });
    await env.C.startRecoveryFromUrl(link());
    check("B15 the recovery session opens in memory", env.C.hasSession() === true, "");
    check("B16 nothing in localStorage after opening the link", st.size === 0, "keys=" + st.size);
    const env2 = makeEnv({ storage: st });
    const has = await env2.C.restoreSession();
    check("B17 a fresh load is still logged out", has === false && env2.C.hasSession() === false, "hasSession=" + has);
    check("B18 storage still empty", st.size === 0, "keys=" + st.size);
  });

  // (c2) The password save fails: nothing from the link is kept.
  await group(7, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st, routes: { putPassword: "e500" } });
    await env.C.startRecoveryFromUrl(link());
    let failed = false;
    try { await env.C.updatePassword("brandnewpass1"); } catch (e) { failed = true; }
    check("B19 the password save failed", failed === true, "");
    check("B20 nothing from the link reached storage", st.size === 0, "keys=" + st.size);
  });

  // (c3) A token refresh inside the pending flow stays in memory; only the
  // successful password save writes the session.
  await group(8, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st });
    await env.C.startRecoveryFromUrl(link({ expiresAt: past() }));
    const okRestore = await env.C.restoreSession();
    check("B21 refresh inside the reset flow works", okRestore === true, "");
    check("B22 refresh did not touch storage", st.size === 0, "keys=" + st.size);
    check("B23 the session is the refreshed one, in memory", env.C.hasSession() === true, "");
    await env.C.updatePassword("brandnewpass2");
    const s = stored(st);
    check("B24 after the save the session is written", !!s && s.user === "user-B", JSON.stringify(s));
  });

  // (d) Normal reset for the account already signed in on this device.
  await group(9, async () => {
    const st = new Map();
    st.set(SESSION_KEY, JSON.stringify({ access_token: "A_AT", refresh_token: "A_RT", expires_at: future(), user: USERS.A }));
    const env = makeEnv({ storage: st });
    const outcome = await outcomeOf(() => env.C.startRecoveryFromUrl(link({ accessToken: "A_AT" })));
    check("B25 a same-account reset link is allowed", outcome === "ALLOWED", outcome);
    await env.C.updatePassword("brandnewpass3");
    const s = stored(st);
    check("B26 signed in afterwards, session on disk", !!s && s.user === "user-A", JSON.stringify(s));
    check("B27 user() is still A", env.C.user() && env.C.user().id === "user-A", "");
  });

  // (d2) token_hash recovery link end to end, then sign out.
  await group(10, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st });
    await env.C.startRecoveryFromUrl({ type: "recovery", tokenHash: "B_HASH" });
    await env.C.updatePassword("brandnewpass4");
    check("B28 a token_hash recovery link works end to end", !!stored(st) && stored(st).user === "user-B", JSON.stringify(stored(st)));
    await env.C.signOut();
    check("B29 sign out clears storage", st.size === 0, "keys=" + st.size);
  });

  // (e) Ordinary auth flows still behave.
  await group(11, async () => {
    const st = new Map();
    const env = makeEnv({ storage: st });
    let signedIn = false;
    try { await env.C.signIn("a@example.test", "rightpass"); signedIn = true; } catch (e) { signedIn = false; }
    check("B30 sign-in works and is stored", signedIn && !!stored(st) && stored(st).user === "user-A", JSON.stringify(stored(st)));
    await env.C.signOut();
    check("B31 sign-out clears storage", st.size === 0, "");

    const env2 = makeEnv({ storage: st });
    const res = await env2.C.signUp("new@example.test", "password123");
    check("B32 signup without a session stores nothing", res.needsConfirmation === true && st.size === 0, JSON.stringify(res));

    const st2 = new Map();
    const env3 = makeEnv({ storage: st2 });
    await env3.C.confirmSignupFromUrl({ type: "signup", accessToken: "B_AT", refreshToken: "B_RT" });
    check("B33 signup confirmation creates no session and stores nothing", env3.C.hasSession() === false && st2.size === 0, "keys=" + st2.size);

    const st3 = new Map();
    const env4 = makeEnv({ storage: st3, hash: "#access_token=B_AT&refresh_token=B_RT&type=magiclink" });
    const l = env4.C.absorbRedirect();
    check("B34 a crafted link stores no session", st3.size === 0 && env4.C.hasSession() === false, JSON.stringify(l));
    check("B35 tokens are stripped from the address bar", env4.win.location.hash === "", "hash=" + env4.win.location.hash);
  });

  // (f) A hostile error_description in the URL must not throw or be echoed.
  await group(12, async () => {
    const env = makeEnv({ hash: "#error=access_denied&error_description=Your+account+is+locked%&type=recovery" });
    let l = null, threw = null;
    try { l = env.C.absorbRedirect(); } catch (e) { threw = e; }
    check("B36 a malformed error link does not throw", threw === null, threw && threw.message);
    check("B37 the error link is flagged and stores nothing", !!l && l.hasError === true && env.store.size === 0, JSON.stringify(l));
  });

  // (g) A plain page load is not a link.
  await group(13, async () => {
    const env = makeEnv({ hash: "#/dashboard" });
    check("B38 a plain hash is not treated as a link", env.C.absorbRedirect() === null, "");
  });
}

/* ====================================================================== *
 * C. What the page loads: no third party, CSP intact, no secret key
 * ====================================================================== */

function pageChecks() {
  section("C. Page load surface (index.html, config.js, assets)");
  const html = read("index.html");

  // C1: no script from another origin. This is the guarantee that matters for
  // a CDN compromise: there is nothing to compromise.
  const scriptSrcs = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const external = scriptSrcs.filter((s) => /^(https?:)?\/\//i.test(s) || /^data:/i.test(s));
  check("C1 every <script src> is this site's own file", external.length === 0, external.join(", ") || scriptSrcs.length + " local scripts");

  // C2: each one exists in the repo (a missing file is a broken page, and a
  // typo is how an external URL sneaks in unnoticed).
  const missing = scriptSrcs
    .map((s) => s.split("?")[0])
    .filter((s) => !/^(https?:)?\/\//i.test(s))
    .filter((s) => !fs.existsSync(path.join(ROOT, s)));
  check("C2 every local script file exists", missing.length === 0, missing.join(", ") || "all present");

  // C3: the CSP is present and pins scripts to this site plus one hash.
  const cspMatch = html.match(/http-equiv=["']Content-Security-Policy["'][^>]*?content="([^"]+)"/i);
  const csp = cspMatch ? cspMatch[1] : "";
  const directive = (name) => {
    const part = csp.split(";").map((d) => d.trim()).find((d) => d.toLowerCase().startsWith(name + " "));
    return part ? part.slice(name.length).trim() : "";
  };
  const scriptSrc = directive("script-src");
  check("C3 the page carries a CSP", !!csp, csp ? "present" : "missing");
  check("C4 script-src allows 'self' and no other origin", /\B'self'/.test(scriptSrc) && !/https?:/.test(scriptSrc), scriptSrc);
  check("C5 script-src does not allow 'unsafe-inline' or 'unsafe-eval'", !/unsafe-inline/.test(scriptSrc) && !/unsafe-eval/.test(scriptSrc), scriptSrc);
  check("C6 default-src is 'self'", directive("default-src") === "'self'", directive("default-src"));
  check("C7 frame-ancestors is 'none'", directive("frame-ancestors") === "'none'", directive("frame-ancestors"));
  check("C8 object-src is 'none'", directive("object-src") === "'none'", directive("object-src"));
  check("C9 connect-src lists only 'self' and the Supabase project",
    directive("connect-src").split(/\s+/).filter(Boolean).every((s) => s === "'self'" || s === "https://clcehpzlpufsobvsgrxg.supabase.co"),
    directive("connect-src"));

  // C10/C11: the inline script's hash in the CSP is the hash of the inline
  // script actually in the page. If someone edits that script without
  // recomputing the hash, the page half-loads, and if someone *adds* a second
  // inline script it silently will not run. Both are caught here.
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const hashes = [...scriptSrc.matchAll(/'sha256-([A-Za-z0-9+/=]+)'/g)].map((m) => m[1]);
  check("C11 the page has exactly one inline script", inline.length === 1, inline.length + " found");
  if (inline.length === 1) {
    const actual = crypto.createHash("sha256").update(inline[0], "utf8").digest("base64");
    check("C10 the CSP hash matches the inline script", hashes.length === 1 && hashes[0] === actual, "csp=" + (hashes[0] || "none") + " actual=" + actual);
  }

  // C12: nothing in the browser bundle is a secret key. The publishable key is
  // public by design; a service-role key or a Supabase secret key would let
  // anyone holding it bypass every row level security policy.
  const bundle = ["config.js", ...fs.readdirSync(path.join(ROOT, "assets")).filter((f) => f.endsWith(".js")).map((f) => "assets/" + f)];
  const secretHits = [];
  for (const f of bundle) {
    const text = read(f);
    // A secret key has a recognisable shape: a new-style sb_secret_... key, or
    // a JWT whose payload claims service_role. The words "service-role key" in
    // a comment are not a key.
    if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(text)) secretHits.push(f + " (sb_secret key)");
    // A JWT whose payload says service_role is the old-style secret key.
    for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.([A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)) {
      let payload = "";
      try { payload = Buffer.from(m[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch (e) { payload = ""; }
      if (/service_role/.test(payload)) secretHits.push(f + " (service_role JWT)");
    }
  }
  check("C12 no secret or service-role key in the browser bundle", secretHits.length === 0, secretHits.join(", ") || bundle.length + " files clean");

  // C13: the only external URLs the app can reach are the Supabase project and
  // WhatsApp share links (an <a href>, never a script).
  const allowed = new Set(["https://clcehpzlpufsobvsgrxg.supabase.co", "https://wa.me"]);
  const foreign = [];
  for (const f of ["index.html", "config.js", ...bundle.filter((b) => b !== "config.js")]) {
    for (const m of read(f).matchAll(/https?:\/\/[A-Za-z0-9.-]+/g)) {
      const origin = m[0];
      if (!allowed.has(origin) && !/w3\.org|schema\.org/.test(origin)) foreign.push(f + " -> " + origin);
    }
  }
  check("C13 no unexpected external origin anywhere in the page or its scripts", foreign.length === 0, foreign.join(", ") || "only Supabase + wa.me");
}

/* ====================================================================== */

async function guarded(name, fn) {
  try { await fn(); }
  catch (e) { check(name + ": the section ran without throwing", false, e && e.message); }
}

(async () => {
  console.log("TuitionDesk security suite — " + new Date().toISOString());
  await guarded("A", csvChecks);
  await guarded("A2", studentOptionChecks);
  await guarded("B", linkChecks);
  await guarded("C", pageChecks);

  const failed = results.filter((r) => !r.pass);
  console.log("\n" + (results.length - failed.length) + "/" + results.length + " checks passed");
  if (failed.length) {
    console.log("FAILED:\n  " + failed.map((f) => f.name).join("\n  "));
    process.exit(1);
  }
})().catch((e) => {
  console.error("SUITE ERROR", e);
  process.exit(2);
});
