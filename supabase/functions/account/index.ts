// Jalan Billing: account server function (runs on Supabase, Mumbai)
// In plain English, it does 5 jobs that the app itself is not allowed to do:
//   login        - turn a USERNAME into the email behind it, check the password, hand back a session
//   signup       - create a new account (needs the shop's sign-up code); it waits for owner approval
//   forgot       - email a password-reset link to the email behind a username
//   set_password - owner (or anyone with the Users permission) sets a new password for someone
//   set_email    - same people change the email behind someone's username
// The secret key it uses never leaves Supabase's servers.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

const SITE = "https://jalanmills-billing.netlify.app";
function originOk(o: string | null) {
  if (!o) return false;
  return o === SITE || /^https:\/\/[a-z0-9-]+--jalanmills-billing\.netlify\.app$/.test(o) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
}
function cors(req: Request) {
  const o = req.headers.get("origin");
  return {
    "Access-Control-Allow-Origin": originOk(o) ? o! : SITE,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const reply = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
const fail = (req: Request, code: string, status = 400) => reply(req, { error: code }, status);

const USERNAME = /^[a-z0-9._]{3,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function mask(email: string) {
  const [u, d] = email.split("@");
  return (u.length <= 2 ? u[0] + "•" : u.slice(0, 2) + "•".repeat(Math.min(6, u.length - 2))) + "@" + d;
}

async function findByLogin(login: string) {
  const l = login.trim().toLowerCase();
  const col = l.includes("@") ? "email" : "username";
  const { data } = await admin.from("profiles")
    .select("id, username, email, full_name, role, active, pending")
    .ilike(col, l.replace(/[%_\\]/g, (c) => "\\" + c)).limit(1).maybeSingle();
  return data;
}

async function tooManyFailures(login: string) {
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count } = await admin.from("login_attempts").select("id", { count: "exact", head: true })
    .ilike("login", login).eq("ok", false).gte("at", since);
  return (count ?? 0) >= 8;
}

async function callerCanManage(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return null;
  const asUser = createClient(URL, ANON, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: ok } = await asUser.rpc("has_perm", { p_key: "users" });
  if (!ok) return null;
  const { data: me } = await admin.from("profiles").select("id, full_name, role").eq("id", u.user.id).single();
  return me;
}

async function guardTarget(req: Request, targetId: string) {
  const me = await callerCanManage(req);
  if (!me) return { err: fail(req, "NOT_ALLOWED", 403) };
  if (me.id === targetId) return { err: fail(req, "USE_MY_ACCOUNT") };
  const { data: t } = await admin.from("profiles").select("id, role, username").eq("id", targetId).maybeSingle();
  if (!t) return { err: fail(req, "NOT_FOUND", 404) };
  if (t.role === "owner" && me.role !== "owner") return { err: fail(req, "OWNER_ONLY", 403) };
  return { me, t };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return fail(req, "BAD_REQUEST", 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return fail(req, "BAD_REQUEST"); }

  try {
    switch (b.action) {
      // ---------------------------------------------------------------- login
      case "login": {
        const login = String(b.login ?? "").trim().toLowerCase().slice(0, 100);
        const password = String(b.password ?? "");
        if (!login || !password) return fail(req, "WRONG_LOGIN", 401);
        if (await tooManyFailures(login)) return fail(req, "TOO_MANY_TRIES", 429);
        const p = await findByLogin(login);
        let session = null;
        if (p?.email) {
          const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: { apikey: ANON, "Content-Type": "application/json" },
            body: JSON.stringify({ email: p.email, password }),
          });
          if (r.ok) session = await r.json();
          else if (r.status === 429) return fail(req, "TOO_MANY_TRIES", 429);
        }
        await admin.from("login_attempts").insert({ login, ok: !!session });
        if (!session) return fail(req, "WRONG_LOGIN", 401);
        if (p!.pending) return fail(req, "PENDING", 403);
        if (!p!.active) return fail(req, "DISABLED", 403);
        return reply(req, { access_token: session.access_token, refresh_token: session.refresh_token });
      }

      // --------------------------------------------------------------- signup
      case "signup": {
        const full_name = String(b.full_name ?? "").trim().replace(/\s+/g, " ");
        const username = String(b.username ?? "").trim().toLowerCase();
        const email = String(b.email ?? "").trim().toLowerCase();
        const phone = String(b.phone ?? "").trim();
        const password = String(b.password ?? "");
        const code = String(b.code ?? "").trim();
        if (full_name.length < 2) return fail(req, "NAME_REQUIRED");
        if (!USERNAME.test(username)) return fail(req, "BAD_USERNAME");
        if (!EMAIL.test(email)) return fail(req, "BAD_EMAIL");
        if (password.length < 8) return fail(req, "SHORT_PASSWORD");
        const { data: s } = await admin.from("settings").select("text_value").eq("key", "signup_code").maybeSingle();
        if (!s?.text_value || code !== s.text_value) return fail(req, "WRONG_SHOP_CODE", 403);
        const { data: taken } = await admin.from("profiles").select("id").ilike("username", username).limit(1);
        if (taken?.length) return fail(req, "USERNAME_TAKEN", 409);
        const { data: emailTaken } = await admin.from("profiles").select("id").ilike("email", email).limit(1);
        if (emailTaken?.length) return fail(req, "EMAIL_TAKEN", 409);
        const { data: created, error } = await admin.auth.admin.createUser({
          email, password, email_confirm: true, user_metadata: { full_name, username },
        });
        if (error || !created?.user) {
          const m = (error?.message ?? "").toLowerCase();
          if (m.includes("already")) return fail(req, "EMAIL_TAKEN", 409);
          if (m.includes("password")) return fail(req, "WEAK_PASSWORD");
          throw error ?? new Error("create failed");
        }
        const { error: pe } = await admin.from("profiles").insert({
          id: created.user.id, full_name, username, email, phone: phone || null,
          role: null, active: false, pending: true,
        });
        if (pe) {
          await admin.auth.admin.deleteUser(created.user.id); // undo half-made account
          if ((pe.message ?? "").includes("username")) return fail(req, "USERNAME_TAKEN", 409);
          throw pe;
        }
        return reply(req, { ok: true });
      }

      // --------------------------------------------------------------- forgot
      case "forgot": {
        const login = String(b.login ?? "").trim().toLowerCase();
        const redirect = originOk(b.origin ?? null) ? b.origin : SITE;
        const p = login ? await findByLogin(login) : null;
        if (p?.email && (p.active || p.pending)) {
          const anon = createClient(URL, ANON, { auth: { persistSession: false } });
          const { error } = await anon.auth.resetPasswordForEmail(p.email, { redirectTo: redirect + "/" });
          if (error && error.status === 429) return fail(req, "TOO_MANY_EMAILS", 429);
          if (error) return fail(req, "EMAIL_NOT_SENT", 502);
          return reply(req, { ok: true, hint: mask(p.email) });
        }
        return reply(req, { ok: true, hint: null });
      }

      // ------------------------------------------------- set_password (admin)
      case "set_password": {
        const { err, me, t } = await guardTarget(req, String(b.user_id ?? ""));
        if (err) return err;
        const password = String(b.password ?? "");
        if (password.length < 8) return fail(req, "SHORT_PASSWORD");
        const { error } = await admin.auth.admin.updateUserById(t!.id, { password });
        if (error) return fail(req, (error.message ?? "").toLowerCase().includes("password") ? "WEAK_PASSWORD" : "FAILED");
        await admin.from("account_changes").insert({ by_user: me!.id, by_name: me!.full_name, target: t!.id, action: "PASSWORD_SET", detail: null });
        return reply(req, { ok: true });
      }

      // ---------------------------------------------------- set_email (admin)
      case "set_email": {
        const { err, me, t } = await guardTarget(req, String(b.user_id ?? ""));
        if (err) return err;
        const email = String(b.email ?? "").trim().toLowerCase();
        if (!EMAIL.test(email)) return fail(req, "BAD_EMAIL");
        const { data: taken } = await admin.from("profiles").select("id").ilike("email", email).neq("id", t!.id).limit(1);
        if (taken?.length) return fail(req, "EMAIL_TAKEN", 409);
        const { error } = await admin.auth.admin.updateUserById(t!.id, { email, email_confirm: true });
        if (error) return fail(req, (error.message ?? "").toLowerCase().includes("already") ? "EMAIL_TAKEN" : "FAILED");
        await admin.from("profiles").update({ email, updated_at: new Date().toISOString() }).eq("id", t!.id);
        await admin.from("account_changes").insert({ by_user: me!.id, by_name: me!.full_name, target: t!.id, action: "EMAIL", detail: email });
        return reply(req, { ok: true });
      }
    }
    return fail(req, "BAD_REQUEST");
  } catch (e) {
    console.error(e);
    return fail(req, "SERVER_ERROR", 500);
  }
});
