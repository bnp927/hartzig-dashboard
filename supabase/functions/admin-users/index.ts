// =====================================================================
//  ADMIN-USERS  (runs on Supabase, not in the browser)
//
//  Making, changing and removing sign-ins needs Supabase's master key,
//  which must never be in the browser. So the admin page asks this
//  small function to do it, and the function first checks that the
//  person asking really is the admin.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const LOGIN_DOMAIN = "heartzig.local"; // sign-in names become name@heartzig.local behind the scenes; no email is ever sent
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, message: string) => json(status, { error: message });

const loginFor = (name: string) =>
  name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
const roleWord = (r: string) => (r === "viewer" ? "Viewer" : r === "admin" ? "Admin" : "Editor");

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cleanName(v: unknown): string | null {
  const name = String(v ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40 || !loginFor(name)) return null;
  return name;
}
function cleanPassword(v: unknown): string | null {
  const p = String(v ?? "");
  return p.length >= 6 && p.length <= 72 ? p : null;
}
function cleanSections(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 50) return null;
  const out = [...new Set(v.map(String))];
  return out.every((s) => /^[a-z0-9_-]{1,40}$/.test(s)) ? out : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail(405, "Use POST.");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(400, "That request wasn't readable."); }
  const action = String(body.action ?? "");

  const log = (user_id: string | null, who: string | null, detail: string, action = "admin") =>
    db.from("activity_log").insert({ user_id, who, action, detail });

  // ---------------------------------------------------- first admin account
  if (action === "setup") {
    const { data: needed } = await db.rpc("setup_needed");
    if (!needed) return fail(403, "The admin account is already set up. Sign in instead.");
    const hash = await sha256(String(body.code ?? "").trim());
    const { data: codeRow } = await db.from("setup_codes").select("code_hash").eq("code_hash", hash).maybeSingle();
    if (!codeRow) return fail(403, "That setup code isn't right.");
    const name = cleanName(body.name), password = cleanPassword(body.password);
    if (!name) return fail(400, "Pick a profile name of 2 to 40 letters or numbers.");
    if (!password) return fail(400, "The password needs at least 6 characters.");
    const login = loginFor(name);
    const { data: made, error } = await db.auth.admin.createUser({
      email: `${login}@${LOGIN_DOMAIN}`, password, email_confirm: true, user_metadata: { display_name: name },
    });
    if (error || !made.user) return fail(400, "Couldn't make the account: " + (error?.message ?? "unknown problem"));
    const { error: pErr } = await db.from("profiles").insert({ id: made.user.id, display_name: name, login, role: "admin", sections: [] });
    if (pErr) { await db.auth.admin.deleteUser(made.user.id); return fail(400, "Couldn't save the profile: " + pErr.message); }
    await db.from("setup_codes").delete().neq("code_hash", "");
    await log(made.user.id, name, "Set up the admin account");
    return json(200, { ok: true, login_email: `${login}@${LOGIN_DOMAIN}` });
  }

  // ---------------------------------------------------- everything else: admin only
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await db.auth.getUser(token);
  if (!who?.user) return fail(401, "Please sign in again.");
  const { data: me } = await db.from("profiles").select("*").eq("id", who.user.id).maybeSingle();
  if (!me || me.role !== "admin") return fail(403, "Only the admin can manage accounts.");

  const target = async (id: unknown) => {
    const { data } = await db.from("profiles").select("*").eq("id", String(id ?? "")).maybeSingle();
    return data;
  };
  const nameTaken = async (login: string, exceptId?: string) => {
    const { data } = await db.from("profiles").select("id").eq("login", login);
    return (data ?? []).some((r) => r.id !== exceptId);
  };

  if (action === "create") {
    const name = cleanName(body.name), password = cleanPassword(body.password);
    const role = body.role === "viewer" ? "viewer" : "editor";
    const sections = cleanSections(body.sections ?? []);
    if (!name) return fail(400, "Pick a profile name of 2 to 40 letters or numbers.");
    if (!password) return fail(400, "The password needs at least 6 characters.");
    if (!sections) return fail(400, "The section list wasn't readable.");
    const login = loginFor(name);
    if (await nameTaken(login)) return fail(400, `Someone is already called "${name}". Pick another profile name.`);
    const { data: made, error } = await db.auth.admin.createUser({
      email: `${login}@${LOGIN_DOMAIN}`, password, email_confirm: true, user_metadata: { display_name: name },
    });
    if (error || !made.user) return fail(400, "Couldn't make the account: " + (error?.message ?? "unknown problem"));
    const { error: pErr } = await db.from("profiles").insert({ id: made.user.id, display_name: name, login, role, sections });
    if (pErr) { await db.auth.admin.deleteUser(made.user.id); return fail(400, "Couldn't save the profile: " + pErr.message); }
    await log(me.id, me.display_name, `Added ${name} as ${roleWord(role)}`);
    return json(200, { ok: true, id: made.user.id });
  }

  if (action === "update") {
    const t = await target(body.id);
    if (!t) return fail(404, "That person isn't here anymore.");
    const changes: Record<string, unknown> = {};
    const said: string[] = [];
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return fail(400, "Pick a profile name of 2 to 40 letters or numbers.");
      const login = loginFor(name);
      if (login !== t.login) {
        if (await nameTaken(login, t.id)) return fail(400, `Someone is already called "${name}".`);
        const { error } = await db.auth.admin.updateUserById(t.id, { email: `${login}@${LOGIN_DOMAIN}`, email_confirm: true });
        if (error) return fail(400, "Couldn't rename: " + error.message);
        changes.login = login;
      }
      if (name !== t.display_name) { changes.display_name = name; said.push(`renamed ${t.display_name} to ${name}`); }
    }
    if (body.role !== undefined && t.role !== "admin") {
      const role = body.role === "viewer" ? "viewer" : "editor";
      if (role !== t.role) { changes.role = role; said.push(`made ${t.display_name} ${roleWord(role)}`); }
    }
    if (body.sections !== undefined && t.role !== "admin") {
      const sections = cleanSections(body.sections);
      if (!sections) return fail(400, "The section list wasn't readable.");
      changes.sections = sections;
      said.push(`changed what ${t.display_name} can see`);
    }
    if (!Object.keys(changes).length) return json(200, { ok: true });
    const { error } = await db.from("profiles").update(changes).eq("id", t.id);
    if (error) return fail(400, "Couldn't save: " + error.message);
    if (said.length) await log(me.id, me.display_name, said.join("; ").replace(/^./, (c) => c.toUpperCase()));
    return json(200, { ok: true });
  }

  if (action === "set_password") {
    const t = await target(body.id);
    if (!t) return fail(404, "That person isn't here anymore.");
    const password = cleanPassword(body.password);
    if (!password) return fail(400, "The password needs at least 6 characters.");
    const { error } = await db.auth.admin.updateUserById(t.id, { password });
    if (error) return fail(400, "Couldn't change the password: " + error.message);
    await log(me.id, me.display_name, `Set a new password for ${t.display_name}`);
    return json(200, { ok: true });
  }

  if (action === "remove") {
    const t = await target(body.id);
    if (!t) return fail(404, "That person isn't here anymore.");
    if (t.role === "admin") return fail(400, "The admin account can't be removed here.");
    const { error } = await db.auth.admin.deleteUser(t.id);
    if (error) return fail(400, "Couldn't remove: " + error.message);
    await log(me.id, me.display_name, `Removed ${t.display_name}'s account`);
    return json(200, { ok: true });
  }

  return fail(400, "Unknown request.");
});
