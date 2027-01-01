// Wayfinder live itinerary: Cloudflare Worker entry point.
// KV keys: plan (plan.json), checks, log, overrides. Secret: TOKEN (not set = nobody gets in).
import { build, daysPayload, publicView } from "./build.js";
import { fetchSky, fetchSpace } from "./weather.js";
import { localNow } from "./astro.js";
import { SW_JS } from "./sw.js";
import INDEX_HTML from "../app/index.html";
import PUBLIC_HTML from "../app/public.html";
import ICON_SVG from "../app/icon.svg";

const JSON_H = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const resp = (code, body, ctype = "application/json", extra = {}) =>
  new Response(body, { status: code, headers: { "Content-Type": ctype, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...extra } });

let PLAN_CACHE = { plan: null, at: 0 };
async function loadPlan(env) {
  if (PLAN_CACHE.plan && Date.now() - PLAN_CACHE.at < 60000) return PLAN_CACHE.plan;
  const raw = await env.KV.get("plan");
  if (!raw) return null;
  const plan = JSON.parse(raw);
  PLAN_CACHE = { plan, at: Date.now() };
  return plan;
}

// Throws when the read fails. Every read that is written back uses this one: a default here would
// replace everything saved with just the new entry.
async function kvRead(env, key, dflt) {
  const v = await env.KV.get(key);
  return v ? JSON.parse(v) : dflt;
}

// For display only: a failed read shows the default.
async function kvJson(env, key, dflt) {
  try { return await kvRead(env, key, dflt); } catch (e) { console.error("KV read failed:", key, (e && e.stack) || String(e)); return dflt; }
}

function authorised(req, url, env) {
  const token = env.TOKEN || "";
  if (!token) return false;   // fail closed: a half-finished deploy must not be open to everyone
  if (url.searchParams.get("k") === token) return true;
  if (req.headers.get("X-Token") === token) return true;
  const cookie = req.headers.get("Cookie") || "";
  return cookie.includes("wfk=" + token);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (path === "/health") return resp(200, JSON.stringify({ ok: true }));
    try {
      const plan = await loadPlan(env);
      if (!plan) return resp(503, JSON.stringify({ error: "no plan in KV; run deploy.py --push" }));
      const ok = authorised(req, url, env);
      const state = async () => ({
        checks: await kvJson(env, "checks", {}), log: await kvJson(env, "log", { entries: [] }), overrides: await kvJson(env, "overrides", {}),
      });

      if (!ok) {
        if (!plan.trip.public) return resp(404, "not found", "text/plain");
        if (path === "/" || path === "/index.html") return resp(200, PUBLIC_HTML, "text/html; charset=utf-8");
        if (path === "/icon.svg") return resp(200, ICON_SVG, "image/svg+xml", { "Cache-Control": "max-age=86400" });
        if (path === "/api/public-days" || path === "/api/public") {
          const [sky, space] = await Promise.all([fetchSky(plan), fetchSpace(plan, hasAurora(plan))]);
          if (path === "/api/public-days") {
            const d = daysPayload(plan, sky, space);
            delete d.kit; delete d.food;
            return resp(200, JSON.stringify(d));
          }
          const day = url.searchParams.get("date") || localNow(plan.trip.tz).date;
          const out = build(plan, sky, space, await state(), day, null, true);
          return resp(200, publicView(plan, out));
        }
        return resp(404, "not found", "text/plain");
      }

      if (req.method === "GET") {
        if (path === "/" || path === "/index.html") {
          const extra = {};
          if (url.searchParams.get("k") === (env.TOKEN || "") && env.TOKEN)
            extra["Set-Cookie"] = `wfk=${env.TOKEN}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
          return resp(200, INDEX_HTML, "text/html; charset=utf-8", extra);
        }
        if (path === "/icon.svg") return resp(200, ICON_SVG, "image/svg+xml", { "Cache-Control": "max-age=86400" });
        if (path === "/sw.js") return resp(200, SW_JS, "text/javascript; charset=utf-8");
        if (path === "/manifest.webmanifest") {
          const m = { name: plan.trip.title, short_name: plan.trip.title.split(" ").slice(0, 2).join(" "), start_url: "/", display: "standalone",
            background_color: "#0C1C2A", theme_color: "#0C1C2A", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
          return resp(200, JSON.stringify(m), "application/manifest+json", { "Cache-Control": "max-age=3600" });
        }
        if (path === "/api/days" || path === "/api/conditions") {
          const [sky, space] = await Promise.all([fetchSky(plan), fetchSpace(plan, hasAurora(plan))]);
          if (path === "/api/days") return resp(200, JSON.stringify(daysPayload(plan, sky, space)));
          const day = url.searchParams.get("date") || localNow(plan.trip.tz).date;
          const label = url.searchParams.get("as") || null;
          return resp(200, JSON.stringify(build(plan, sky, space, await state(), day, label, false)));
        }
        if (path === "/api/log") return resp(200, JSON.stringify(await kvJson(env, "log", { entries: [] })));
        if (path === "/api/checks") return resp(200, JSON.stringify(await kvJson(env, "checks", {})));
        if (path === "/api/overrides") return resp(200, JSON.stringify(await kvJson(env, "overrides", {})));
        if (path === "/api/plan") return resp(200, JSON.stringify(plan));
        return resp(404, "not found", "text/plain");
      }

      if (req.method === "POST") {
        const body = await req.json().catch(() => ({}));
        const stamp = localNow(plan.trip.tz);
        const nowIso = `${stamp.date}T${String(Math.floor(stamp.mins / 60)).padStart(2, "0")}:${String(stamp.mins % 60).padStart(2, "0")}`;
        if (path === "/api/checks") {
          const key = String(body.key || "").slice(0, 120);
          if (!key) return resp(400, JSON.stringify({ error: "key required" }));
          const data = await kvRead(env, "checks", {});
          if (body.done) data[key] = nowIso; else delete data[key];
          await env.KV.put("checks", JSON.stringify(data));
          return resp(200, JSON.stringify(data));
        }
        if (path === "/api/overrides") {
          // {date, id, at: "HH:MM" | null} — re-time a step on the day; null clears it
          const key = `${String(body.date || "").slice(0, 10)}:${String(body.id || "").slice(0, 40)}`;
          if (!body.date || !body.id) return resp(400, JSON.stringify({ error: "date and id required" }));
          const data = await kvRead(env, "overrides", {});
          if (body.at && /^([01]?\d|2[0-3]):[0-5]\d$/.test(body.at)) data[key] = body.at; else delete data[key];
          await env.KV.put("overrides", JSON.stringify(data));
          return resp(200, JSON.stringify(data));
        }
        if (path === "/api/log") {
          const actions = new Set([...(plan.log_actions || []).map((a) => a.id), "went", "detour", "passed", "washed"]);
          const entry = {
            date: String(body.date || "").slice(0, 10), window: String(body.window || "").slice(0, 40),
            action: actions.has(body.action) ? body.action : "detour", site: String(body.site || "").slice(0, 80),
            note: String(body.note || "").slice(0, 600), id: Date.now(), logged_at: nowIso,
          };
          const data = await kvRead(env, "log", { entries: [] });
          data.entries.push(entry);
          await env.KV.put("log", JSON.stringify(data));
          PLAN_CACHE.at = 0;
          return resp(200, JSON.stringify(data));
        }
        return resp(404, "not found", "text/plain");
      }
      return resp(405, "method not allowed", "text/plain");
    } catch (e) {
      // path only: the query string can carry the token
      console.error(req.method, path, (e && e.stack) || String(e));
      return resp(500, JSON.stringify({ error: String(e && e.message || e) }));
    }
  },
};

const hasAurora = (plan) => (plan.windows || []).some((w) => w.grade === "aurora") || JSON.stringify(plan.ladder || []).includes('"gate":"kp"');
