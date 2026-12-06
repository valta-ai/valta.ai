// /admin on valta.ai: password-protected dashboard for the "Valta.ai Agency Clients" sheet.
// Added 2026-12-06 (asked by Jing, made via Claude). See CHANGELOG.md.
//
// This repo is public, so nothing private lives in this file. Three encrypted settings in
// Cloudflare (contact@valta.ai account → Workers & Pages → valta-ai → Settings → Variables
// and Secrets, Production) hold everything:
//   ADMIN_PASSWORD   the dashboard password
//   SHEET_API_URL    the Google Apps Script web app URL that reads the private sheet
//   SHEET_API_TOKEN  the shared token the Apps Script checks
// The Apps Script code is in docs/admin-sheet-reader.gs.
//
// Routes: GET /admin (sign-in page or dashboard), POST /admin (sign in), /admin/logout,
// /admin/data (sheet as JSON, signed-in only).
// Undo: delete the functions/admin folder and push.

import DASHBOARD from "./dashboard.html";

const COOKIE = "valta_admin";
const SESSION_SECONDS = 12 * 60 * 60;
const SHEET_NAME = "Valta.ai Agency Clients";
const enc = new TextEncoder();

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", enc.encode("valta-admin:" + secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
}

// Compares two strings without leaking where they differ: hash both, then compare the hashes.
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const ua = new Uint8Array(x), ub = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < ua.length; i++) d |= ua[i] ^ ub[i];
  return d === 0;
}

async function signedIn(request, secret) {
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)valta_admin=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return same(sig, await hmac(secret, exp));
}

const headers = (type = "text/html; charset=utf-8") => ({
  "Content-Type": type,
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
});

function page(title, body, status = 200) {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<style>
:root{--bg:#fff;--fg:#14181f;--muted:#5d6573;--line:#e3e6eb;--accent:#1f6feb;--err:#b42318}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);
  font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
.card{width:100%;max-width:380px;border:1px solid var(--line);border-radius:12px;padding:24px;display:flex;flex-direction:column;gap:14px}
h1{font-size:20px;margin:0}
p{margin:0;color:var(--muted);font-size:14px}
label{font-size:13px;color:var(--muted)}
input{width:100%;font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--fg)}
input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button{font:600 15px inherit;padding:10px;border:0;border-radius:8px;background:var(--accent);color:#fff;cursor:pointer}
.err{color:var(--err);font-size:14px}
</style></head><body>${body}</body></html>`, { status, headers: headers() });
}

function loginPage(error) {
  return page("Sign in · Valta.ai admin", `<form class="card" method="post" action="/admin">
<h1>Valta.ai admin</h1>
<p>Enter the password to open the agency clients dashboard.</p>
${error ? `<div class="err" role="alert">${error}</div>` : ""}
<div><label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div>
<button type="submit">Sign in</button>
</form>`, error ? 401 : 200);
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/admin";
  const secure = url.protocol === "https:" ? "; Secure" : "";
  const cookie = (v, age) => `${COOKIE}=${v}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;

  if (!env.ADMIN_PASSWORD) {
    return page("Valta.ai admin", `<div class="card"><h1>Not set up yet</h1>
<p>The admin password has not been added in Cloudflare. Add ADMIN_PASSWORD, SHEET_API_URL and SHEET_API_TOKEN under the valta-ai Pages project's Variables and Secrets, then redeploy.</p></div>`, 503);
  }

  if (path === "/admin/logout") {
    return new Response(null, { status: 303, headers: { Location: "/admin", "Cache-Control": "no-store", "Set-Cookie": cookie("", 0) } });
  }

  if (request.method === "POST" && path === "/admin") {
    let pw = "";
    try { pw = String((await request.formData()).get("password") || ""); } catch {}
    if (!pw || !(await same(pw, env.ADMIN_PASSWORD))) {
      await new Promise((r) => setTimeout(r, 600)); // slows down password guessing
      return loginPage("That password is not right. Try again.");
    }
    const exp = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    return new Response(null, { status: 303, headers: {
      Location: "/admin", "Cache-Control": "no-store",
      "Set-Cookie": cookie(encodeURIComponent(`${exp}.${await hmac(env.ADMIN_PASSWORD, exp)}`), SESSION_SECONDS) } });
  }

  if (!(await signedIn(request, env.ADMIN_PASSWORD))) {
    return path === "/admin/data"
      ? new Response(JSON.stringify({ error: "Signed out. Reload the page and sign in again." }), { status: 401, headers: headers("application/json") })
      : loginPage();
  }

  if (path === "/admin/data") {
    if (!env.SHEET_API_URL || !env.SHEET_API_TOKEN) {
      return new Response(JSON.stringify({ error: "SHEET_API_URL or SHEET_API_TOKEN is not set in Cloudflare." }), { status: 503, headers: headers("application/json") });
    }
    try {
      const src = new URL(env.SHEET_API_URL);
      src.searchParams.set("token", env.SHEET_API_TOKEN);
      src.searchParams.set("sheet", SHEET_NAME);
      const r = await fetch(src.toString(), { redirect: "follow" });
      const text = await r.text();
      let data;
      try { data = JSON.parse(text); } catch {
        throw new Error("The Apps Script did not return data. Check that it is deployed as a web app with access set to Anyone.");
      }
      if (data.error) throw new Error("The Apps Script said: " + data.error);
      if (!Array.isArray(data.values)) throw new Error("The Apps Script returned no rows.");
      return new Response(JSON.stringify(data), { headers: headers("application/json") });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: headers("application/json") });
    }
  }

  return new Response(DASHBOARD, { headers: headers() });
}
