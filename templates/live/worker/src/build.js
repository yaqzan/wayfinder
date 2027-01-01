// Assemble one day: derived timeline, graded windows, ranked ladder, day verdict. Pure given inputs.
import { sunTimes, moonReport, tzOffsetHours, localNow } from "./astro.js";
import { accessor, spanWeather } from "./weather.js";
import { deriveTimeline, windowTime, fmt12, clock } from "./timeline.js";
import { gradeHorizon, gradeSea, gradeAurora, dayVerdict, evalGates, rankLadder } from "./grade.js";

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const mapsUrl = (q) => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(String(q));
export const uberUrl = (r) => {
  let q = `action=setPickup&pickup=my_location&dropoff[latitude]=${r.lat}&dropoff[longitude]=${r.lon}&dropoff[nickname]=${encodeURIComponent(r.nickname || "")}`;
  if (r.address) q += "&dropoff[formatted_address]=" + encodeURIComponent(r.address);
  return "https://m.uber.com/ul/?" + q;
};

function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
function pretty(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/**
 * @param plan       plan.json
 * @param sky        fetchSky()
 * @param space      fetchSpace()
 * @param state      {checks, log, overrides} from KV
 * @param dateStr    real forecast date
 * @param labelAs    trip date identity for rehearsal (or null)
 * @param pub        public (forecast-only) view
 */
export function build(plan, sky, space, state, dateStr, labelAs = null, pub = false) {
  const trip = plan.trip;
  const home = plan.sites[trip.home];
  const at = accessor(sky, trip.home);
  const shown = labelAs || dateStr;
  const weekday = weekdayOf(shown);
  const sun = sunTimes(shown, home.lat, home.lon, trip.tz);
  const tzOff = tzOffsetHours(trip.tz, new Date(Date.parse(shown + "T12:00:00Z")));
  const now = localNow(trip.tz);
  const tonight = dateStr === now.date;
  const windows = Object.fromEntries((plan.windows || []).map((w) => [w.id, w]));
  const aurora = (plan.windows || []).find((w) => w.grade === "aurora");
  const moon = aurora ? moonReport(shown, home.lat, home.lon, trip.tz, aurora.span || [22, 2]) : null;
  const dayHours = trip.day_hours || [9, 16];
  const ctx = { plan, at, day: dateStr, sun, space, moon, tonight, tzOff, weekday, dayHours };

  // what's retired: decisions with retire lists + log actions that retire windows
  const retired = new Set();
  for (const d of plan.decisions || []) if (typeof d === "object" && d.retire) d.retire.forEach((w) => retired.add(w));
  const realLog = (state.log.entries || []).filter((e) => !String(e.note || "").startsWith("[rehearsal]"));
  for (const w of plan.windows || []) if (w.retired_by && realLog.some((e) => e.action === w.retired_by)) retired.add(w.id);

  const out = {
    date: dateStr, shown_as: shown, rehearsing: !!labelAs, weekday, pretty: pretty(shown),
    is_trip_day: trip.days.includes(shown), has_forecast: at.days.includes(dateStr),
    sun: { sunrise: fmt12(sun.sunrise), sunset: fmt12(sun.sunset), dark: fmt12(sun.dark) },
    moon, windows: [], generated: new Date().toISOString(),
  };
  if (aurora) {
    out.solar_wind = { bz: space.bz ?? null, bt: space.bt ?? null, speed: space.speed ?? null, trigger: space.bz !== null && space.bz !== undefined && space.bz <= (aurora.bz_trigger ?? -10) };
    out.ovation = space.ovation || {};
    out.hemispheric_power = space.hemi || {};
    out.alerts = space.alerts || [];
    out.outlook_27day = Object.fromEntries(trip.days.filter((t) => space.outlook && space.outlook[t]).map((t) => [t, space.outlook[t]]));
  }

  // ---- windows
  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
  for (const w of plan.windows || []) {
    if (w.days && !w.days.includes(weekday)) continue;
    if (w.trip_only && !trip.days.includes(shown)) continue;
    const wt = windowTime(w, sun);
    const vars = { time: fmt12(wt) || "", dark: fmt12(sun.dark) || "", sunrise: fmt12(sun.sunrise) || "", sunset: fmt12(sun.sunset) || "" };
    let card;
    if (w.grade === "horizon") {
      if (wt === null) continue;
      const key = w.sites[0], s = plan.sites[key];
      const c = at(dateStr, Math.floor(wt / 60), key);
      const [code, msg, score] = gradeHorizon(c);
      card = { verdict: code, detail: msg, score, site: s.name, siteKey: key, maps: mapsUrl(`${s.lat},${s.lon}`),
        temp: c.temp ?? null, feels: c.feels ?? null, cloud: c.cloud ?? null, high_cloud: c.high ?? null, vis: c.vis ?? null };
      vars.leave = s.leave ? fmt12(sMins(s.leave)) : "";
    } else if (w.grade === "sea") {
      const key = w.sites[0], s = plan.sites[key];
      const [h0, h1] = w.span;
      const sw = spanWeather(at, dateStr, key, h0, h1);
      const [code, msg, score] = gradeSea(sw);
      card = { verdict: code, detail: msg, score: Math.min(score, w.score_cap ?? 99), site: s.name, siteKey: key,
        maps: mapsUrl(w.place || `${s.lat},${s.lon}`), temp: sw?.temp ?? null, feels: sw?.feels ?? null,
        cloud: sw ? Math.round(sw.cloud) : null, vis: sw?.vis_min ?? null, gust: sw ? Math.round(sw.gust_max ?? sw.wind_max ?? 0) : null, pop: sw ? Math.round(sw.pop_max ?? 0) : null };
    } else if (w.grade === "aurora") {
      const g = gradeAurora(w, ctx);
      const s = g.siteKey ? plan.sites[g.siteKey] : null;
      card = { verdict: g.code, detail: g.msg, score: g.score, site: g.site || "(no site forecast)", siteKey: g.siteKey,
        maps: s ? mapsUrl(`${s.lat},${s.lon}`) : null, kp: g.kp, cloud: g.cloud, ovation_probability: g.prob, oval_degrees_away: g.edge,
        hemispheric_power: space.hemi?.gw ?? null, moon_note: moon?.verdict, wind_reason: g.why, temp: g.temp,
        site_options: g.ranked.map((r) => ({ ...r, leave: r.leave ? fmt12(sMins(r.leave)) : null, maps: mapsUrl(`${plan.sites[r.key].lat},${plan.sites[r.key].lon}`) })) };
      vars.leave = g.leave ? fmt12(sMins(g.leave)) : "";
    } else continue;
    if (w.score_cap !== undefined) card.score = Math.min(card.score, w.score_cap);
    const isRetired = retired.has(w.id);
    if (isRetired && !pub) card.detail = "Retired: this is a photo op now, not a decision. " + card.detail;
    out.windows.push({
      id: w.id, kind: w.grade, label: w.label, time: fmt12(wt), retired: isRetired, ...card,
      run: (w.run || []).map(([t, txt]) => [fill(t, vars), fill(txt, vars)]), note: w.note || "",
    });
  }
  out.windows.sort((a, b) => (a.retired - b.retired) || (b.score - a.score));

  // ---- day verdict + ladder
  const dv = dayVerdict(spanWeather(at, dateStr, trip.home, dayHours[0], dayHours[1]));
  out.day_weather = dv;
  const doneEarlier = new Set();
  for (const k of Object.keys(state.checks || {})) {
    const m = /^(\d{4}-\d{2}-\d{2}):[^:]+:o(.+)$/.exec(k);
    if (m && m[1] < shown) doneEarlier.add(m[2]);
  }
  const ladder = rankLadder(plan, ctx, dv.verdict === "UNKNOWN" ? "DRY" : dv.verdict, doneEarlier);

  if (pub) return out;

  // ---- plan for the day
  const day = plan.days[shown];
  const overrides = {};
  for (const [k, v] of Object.entries(state.overrides || {})) {
    const [d, id] = k.split(":");
    if (d === shown) overrides[id] = v;
  }
  if (day) {
    const { rows, slack } = deriveTimeline(day, windows, sun, overrides);
    const items = rows.map((r) => {
      const st = { ...r.step };
      st.time = r.start === null ? "—" : fmt12(r.start);
      st.at24 = r.start === null ? null : clock(r.start);
      st.ends = r.end === null ? null : fmt12(r.end);
      st.derived = r.derived;
      st.overridden = !!overrides[st.id];
      st.slack = r.slack;
      // A named place beats site coordinates: `site` is the weather point and may be a rough
      // centroid; `place` is the real destination (a trailhead, a lot, an address).
      if (st.site && plan.sites[st.site]) st.maps = mapsUrl(`${plan.sites[st.site].lat},${plan.sites[st.site].lon}`);
      if (st.place) st.maps = mapsUrl(st.place);
      if (st.site && plan.sites[st.site]?.no_signal) st.no_signal = true;
      if (st.ride) { st.uber = uberUrl(st.ride); st.maps = mapsUrl(`${st.ride.lat},${st.ride.lon}`); }
      if (st.gates) {
        const g = evalGates(st.gates, ctx);
        st.live = g.note ? `${dv.verdict !== "UNKNOWN" ? dv.summary + " " : ""}${g.note}.` : dv.verdict !== "UNKNOWN" ? dv.summary : "";
        st.gate_status = g.status;
        delete st.gates;
      }
      if (st.dynamic === "ladder") {
        st.opts = ladder;
        if (dv.verdict === "UNKNOWN") { st.title = "Ladder: no forecast yet"; st.detail = dv.summary; }
        else if (dv.verdict === "DRY") { st.title = "Ladder: not needed today"; st.detail = dv.summary + " The main plan stands. Options kept below in case it turns."; }
        else if (dv.verdict === "SHOWERY") { st.title = "Showery: main plan with a rain buffer"; st.detail = dv.summary + " Run the plan; keep the first option below as the bail-out."; }
        else { st.title = "Washout: pick from the ladder"; st.detail = dv.summary + " Ranked for today's conditions, best first."; }
      }
      for (const o of st.opts || []) if (o.place && !o.maps) o.maps = mapsUrl(o.place);
      if (st.window) st.window_time = fmt12(windowTime(windows[st.window], sun));
      return st;
    });
    out.plan = { headline: day.headline || "", notes: day.notes || [], items, slack, buffer: day.buffer || 0 };
  } else out.plan = { headline: "", notes: [], items: [], slack: 0, buffer: 0 };
  out.kit = plan.kit || [];
  out.food = (plan.food || []).map((f) => ({ ...f, maps: f.place ? mapsUrl(f.place) : null }));
  out.decisions = (plan.decisions || []).map((d) => (typeof d === "string" ? d : d.text));
  out.retired = [...retired];
  out.log_actions = [...(plan.log_actions || []), { id: "went", label: "Went, no outcome" }, { id: "detour", label: "Unscripted detour", style: "det" }, { id: "passed", label: "Passed on it" }, { id: "washed", label: "Washed out" }];
  return out;
}

function sMins(hhmm) { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + m; }

/** /api/days payload. */
export function daysPayload(plan, sky, space) {
  const at = accessor(sky, plan.trip.home);
  const days = at.days;
  const today = localNow(plan.trip.tz).date;
  return {
    title: plan.trip.title, region: plan.trip.region || "", tz: plan.trip.tz,
    forecast_days: days, trip_days: plan.trip.days, today, trip_in_range: plan.trip.days.some((t) => days.includes(t)),
    has_aurora: (plan.windows || []).some((w) => w.grade === "aurora"),
    outlook_27day: Object.fromEntries(plan.trip.days.filter((t) => space.outlook && space.outlook[t]).map((t) => [t, space.outlook[t]])),
    kit: plan.kit || [],
    food: (plan.food || []).map((f) => ({ ...f, maps: f.place ? mapsUrl(f.place) : null })),
  };
}

const PUBLIC_FIELDS = ["date", "shown_as", "weekday", "pretty", "is_trip_day", "has_forecast", "sun", "moon", "solar_wind", "ovation",
  "hemispheric_power", "alerts", "outlook_27day", "day_weather", "generated"];
const PUBLIC_WINDOW = ["id", "kind", "label", "time", "site", "maps", "verdict", "detail", "score", "kp", "cloud", "ovation_probability",
  "oval_degrees_away", "hemispheric_power", "moon_note", "wind_reason", "site_options", "temp", "feels", "high_cloud", "vis", "gust", "pop", "note"];

/** Allowlist projection + fail-closed tripwire. Throws if private-sounding text survives. */
export function publicView(plan, out) {
  const pub = Object.fromEntries(PUBLIC_FIELDS.map((k) => [k, out[k]]));
  pub.windows = (out.windows || []).map((w) => Object.fromEntries(PUBLIC_WINDOW.filter((k) => k in w).map((k) => [k, w[k]])));
  const body = JSON.stringify(pub);
  if (plan.trip.tripwire && new RegExp(plan.trip.tripwire, "i").test(body)) throw new Error("public view failed sanitization");
  return body;
}
