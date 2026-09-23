// Graders, gates, day verdict, ladder ranking. Fixed vocabulary; thresholds come from plan.json.
import { spanWeather, kpOver } from "./weather.js";

// ---------------------------------------------------------------- horizon (a moment: sunrise/sunset)
export function gradeHorizon(c) {
  if (!c || c.cloud === null || c.cloud === undefined) return ["WAIT", "no forecast data for this hour yet", 0];
  const v = (c.vis ?? 99999) / 1000;
  const cloud = c.cloud, low = c.low;
  if (v < 5) return ["NO", `fog: visibility ${v.toFixed(1)} km, the horizon is gone`, 0];
  if (low !== null && low !== undefined && low >= 80) return ["NO", `low cloud ${low}%: sitting right on the horizon`, 0];
  if (cloud >= 15 && cloud <= 55 && v >= 15) return ["BEST", `${cloud}% cloud, ${Math.round(v)} km visibility: broken cloud over a clean horizon. This is the good version.`, 4];
  if (cloud <= 50 && v >= 10) return ["GO", `${cloud}% cloud, ${Math.round(v)} km visibility: clean and reliable, a little plainer.`, 3];
  if (cloud <= 70 && v >= 5) return ["MAYBE", `${cloud}% cloud, ${Math.round(v)} km visibility: partly obscured. Could go either way.`, 2];
  return ["NO", `${cloud}% cloud: overcast to the horizon.`, 0];
}

// ---------------------------------------------------------------- sea (a span: a boat)
export function gradeSea(w) {
  if (!w) return ["WAIT", "no forecast for the sailing window yet", 0];
  const gust = w.gust_max ?? w.wind_max ?? 0, pop = w.pop_max ?? 0, cloud = w.cloud ?? 0, vis = w.vis_min ?? 99999;
  let out;
  if (pop >= 60 || gust >= 60) out = ["NO", `${Math.round(pop)}% rain, gusts to ${Math.round(gust)} km/h: the sea is wrong for it.`, 0];
  else if (gust >= 45 || pop >= 40) out = ["MAYBE", `Gusts to ${Math.round(gust)} km/h, ${Math.round(pop)}% rain: the operator's call. Phone before driving down.`, 1];
  else if (gust < 25 && cloud < 70 && vis > 8000) out = ["BEST", `Gusts under ${Math.round(gust) + 1} km/h, ${Math.round(cloud)}% cloud, clear air: as good as it gets.`, 2];
  else out = ["GO", `Gusts to ${Math.round(gust)} km/h, ${Math.round(cloud)}% cloud: sailable. Sit midships if you're prone to it.`, 2];
  if (vis < 2000 && (out[0] === "GO" || out[0] === "BEST")) out = ["MAYBE", `Fog on the water (${(vis / 1000).toFixed(1)} km visibility): you'd hear the birds, not see them.`, 1];
  return out;
}

// ---------------------------------------------------------------- aurora (a span, many sites)
export function gradeAurora(win, ctx) {
  const { plan, at, day, sun, space, moon, tonight, tzOff } = ctx;
  const [h0, h1] = win.span || [22, 2];
  const ranked = [];
  for (const key of win.sites) {
    const w = spanWeather(at, day, key, h0, h1);
    if (!w) continue;
    const s = plan.sites[key];
    ranked.push({ key, name: s.name, cloud: Math.round(w.cloud_min), vis_km: w.vis_min !== null ? Math.round(w.vis_min / 1000) : null,
      leave: s.leave || null, why: s.why || "", temp: w.temp });
  }
  ranked.sort((a, b) => a.cloud - b.cloud || win.sites.indexOf(a.key) - win.sites.indexOf(b.key));
  const top = ranked[0] || null;
  const best = top ? top.cloud : null;
  let why = top ? top.why : "";
  if (ranked.length > 1 && ranked[1].cloud - top.cloud >= 15) why += `  Clearest of ${ranked.length} tonight by ${ranked[1].cloud - top.cloud} points over ${ranked[1].name}.`;

  // Kp over the local span, converted to UTC.
  const [y, m, d] = day.split("-").map(Number);
  const startUTC = Date.UTC(y, m - 1, d, h0, 0) - tzOff * 3600000;
  const len = ((h1 - h0 + 24) % 24) || 4;
  const endUTC = startUTC + len * 3600000;
  const kp = space.kpbin ? kpOver(space.kpbin, startUTC, endUTC) : null;
  const bz = space.bz ?? null;
  const prob = tonight ? space.ovation?.probability_here ?? null : null;
  const edge = tonight ? space.ovation?.degrees_away ?? null : null;
  const kpGo = win.kp_go ?? 5, kpBest = win.kp_best ?? 6, bzTrig = win.bz_trigger ?? -10;
  const skyOk = best !== null && best <= 60;
  const moonpen = moon && moon.up_in_window && moon.illumination >= 50;
  let code, msg, score;
  if (kp === null || best === null) [code, msg, score] = ["WAIT", "Forecast doesn't reach this night yet. Kp publishes ~3 days ahead; OVATION only ~90 minutes.", 0];
  else if (!skyOk) [code, msg, score] = ["NO", `Best cloud in the window is ${best}%. Coastal fog does not burn off after dark: if it's shut at 9 PM it stays shut.`, 0];
  else if (prob !== null && prob >= 10) [code, msg, score] = ["BEST", `OVATION puts aurora probability at ${prob}% directly overhead with ${best}% cloud. This is NOAA's own model saying the oval is on you.`, 6];
  else if (kp >= kpBest) [code, msg, score] = ["BEST", `Kp ${kp.toFixed(1)} with ${best}% cloud. You're inside the oval: structure and movement, not a squint. Outranks everything.`, 5];
  else if (kp >= kpGo) [code, msg, score] = ["GO", `Kp ${kp.toFixed(1)} with ${best}% cloud. Oval edge roughly overhead: expect a glow low on the horizon. A phone on night mode sees colour your eye struggles with.`, 3];
  else if (bz !== null && bz <= bzTrig) [code, msg, score] = ["GO", `Kp only ${kp.toFixed(1)}, but live Bz is ${bz > 0 ? "+" : ""}${bz} nT. Sustained southward Bz is an act-now trigger independent of the daily forecast.`, 3];
  else if (edge !== null && edge <= 4) [code, msg, score] = ["GO", `Oval edge is only ${edge}° away and the sky is open. Marginal, but close enough to be worth the drive.`, 2];
  else {
    const extra = edge !== null ? ` Oval edge is ${edge}° away, roughly ${Math.round(edge * 111)} km.` : "";
    [code, msg, score] = ["HOLD", `Kp ${kp.toFixed(1)}: geomagnetically flat.${extra} Sky is fine but the sun is quiet. Go to bed.`, 1];
  }
  if (moonpen && score >= 2) msg += ` Note: the moon is up and ${moon.illumination}% lit; faint structure will be washed out.`;
  return { code, msg, score, kp, cloud: best, site: top ? top.name : null, siteKey: top ? top.key : null, leave: top ? top.leave : null,
    why, ranked, prob, edge, temp: top ? top.temp : null };
}

// ---------------------------------------------------------------- day verdict
export function dayVerdict(w) {
  if (!w) return { verdict: "UNKNOWN", summary: "No hourly forecast for this day yet." };
  const pop = w.pop || 0, popMax = w.pop_max ?? pop, cloud = w.cloud || 0, wind = w.gust_max ?? w.wind_max ?? 0;
  let verdict;
  // Mean POP hides a front arriving mid-afternoon (Sept 5 2026: 23% mean, 90%+ by 14:00). Grade the worst hour too.
  if (pop >= 60 || popMax >= 80 || (cloud >= 90 && pop >= 40)) verdict = "WASHOUT";
  else if (pop >= 35 || popMax >= 60) verdict = "SHOWERY";
  else verdict = "DRY";
  const summary = `${verdict[0] + verdict.slice(1).toLowerCase()}: ${Math.round(pop)}% chance of rain (peak ${Math.round(popMax)}%), ${Math.round(cloud)}% cloud, gusts to ${Math.round(wind)} km/h through the day.`;
  return { verdict, summary, pop: Math.round(pop), pop_max: Math.round(popMax), cloud: Math.round(cloud), gust: Math.round(wind) };
}

// ---------------------------------------------------------------- gates
/** -> {status: ok|risk|fail|unknown|closed, note, penalty} */
export function evalGate(g, ctx) {
  const { plan, at, day, sun, space, weekday, dayHours } = ctx;
  const site = g.site || plan.trip.home;
  const [h0, h1] = g.hours || dayHours;
  const label = g.label ? g.label + " " : "";
  switch (g.gate) {
    case "hours": {
      if (g.days && !g.days.includes(weekday)) return { status: "closed", note: `closed ${weekday}s`, penalty: 0 };
      if (g.closed && g.closed.includes(day)) return { status: "closed", note: `closed ${day}`, penalty: 0 };
      return { status: "ok", note: "", penalty: 0 };
    }
    case "rain": {
      const w = spanWeather(at, day, site, h0, h1);
      if (!w) return { status: "unknown", note: "no forecast yet", penalty: 0 };
      const risk = g.risk || { pop: 35, pop_max: 60 }, fail = g.fail || { pop: 60, pop_max: 80 };
      const pop = w.pop || 0, pm = w.pop_max ?? pop;
      if (pop >= (fail.pop ?? 999) || pm >= (fail.pop_max ?? 999)) return { status: "fail", note: `${label}washout: ${Math.round(pop)}% rain (peak ${Math.round(pm)}%)`, penalty: 30 };
      if (pop >= (risk.pop ?? 999) || pm >= (risk.pop_max ?? 999)) return { status: "risk", note: `${label}showery: ${Math.round(pop)}% rain (peak ${Math.round(pm)}%)`, penalty: 5 };
      return { status: "ok", note: `${label}dry: ${Math.round(pop)}% rain`, penalty: 0 };
    }
    case "wind": {
      const w = spanWeather(at, day, site, h0, h1);
      if (!w) return { status: "unknown", note: "no forecast yet", penalty: 0 };
      const gust = w.gust_max ?? w.wind_max ?? 0;
      if (gust >= g.fail) return { status: "fail", note: `${label}likely suspended (gusts to ${Math.round(gust)} km/h)`, penalty: 30 };
      if (gust >= g.risk) return { status: "risk", note: `${label}at risk (gusts to ${Math.round(gust)} km/h)`, penalty: 5 };
      return { status: "ok", note: `${label}should run (gusts to ${Math.round(gust)} km/h)`, penalty: 0 };
    }
    case "visibility": {
      const w = spanWeather(at, day, site, h0, h1);
      if (!w) return { status: "unknown", note: "no forecast yet", penalty: 0 };
      const vis = (w.vis_min ?? 99999) / 1000, low = w.low || 0;
      const fogged = (g.vis_km !== undefined && vis < g.vis_km) || (g.low_cloud !== undefined && low >= g.low_cloud);
      if (fogged) return { status: "risk", note: `${label}fogged (${vis.toFixed(1)} km visibility, ${Math.round(low)}% low cloud)`, penalty: 8 };
      return { status: "ok", note: `${label}has visibility (${Math.round(vis)} km)`, penalty: 0 };
    }
    case "sea": {
      const w = spanWeather(at, day, site, h0, h1);
      if (!w) return { status: "unknown", note: "no forecast yet", penalty: 0 };
      const risk = g.risk || { gust: 45, pop: 40 }, fail = g.fail || { gust: 60, pop: 60 };
      const gust = w.gust_max ?? w.wind_max ?? 0, pop = w.pop_max ?? 0;
      if (gust >= (fail.gust ?? 999) || pop >= (fail.pop ?? 999)) return { status: "fail", note: `${label}sea is wrong (gusts ${Math.round(gust)} km/h, ${Math.round(pop)}% rain)`, penalty: 30 };
      if (gust >= (risk.gust ?? 999) || pop >= (risk.pop ?? 999)) return { status: "risk", note: `${label}rough: the operator's call, phone first (gusts ${Math.round(gust)} km/h)`, penalty: 8 };
      if (gust >= 30) return { status: "ok", note: `${label}lumpy, sit midships (gusts ${Math.round(gust)} km/h)`, penalty: 2 };
      return { status: "ok", note: `${label}calm enough (gusts ${Math.round(gust)} km/h)`, penalty: -5 };
    }
    case "sky": {
      const hh = typeof g.hour === "number" ? g.hour : sun[g.hour] !== null && sun[g.hour] !== undefined ? Math.floor(sun[g.hour] / 60) : null;
      if (hh === null) return { status: "unknown", note: "no solar time", penalty: 0 };
      const c = at(day, hh, site);
      if (!c || c.cloud === null || c.cloud === undefined) return { status: "unknown", note: "no forecast yet", penalty: 0 };
      const max = g.max_cloud ?? 60;
      if (c.cloud > max) return { status: "fail", note: `${label}sky shut (${c.cloud}% cloud at ${g.hour})`, penalty: 30 };
      return { status: "ok", note: `${label}${c.cloud}% cloud at ${g.hour}`, penalty: 0 };
    }
    case "kp": {
      const [y, m, d] = day.split("-").map(Number);
      const s = Date.UTC(y, m - 1, d, 0, 0) - ctx.tzOff * 3600000;
      const kp = space.kpbin ? kpOver(space.kpbin, s, s + 86400000 + 6 * 3600000) : null;
      if (kp === null) return { status: "unknown", note: "no Kp forecast yet", penalty: 0 };
      if (kp < g.min) return { status: "fail", note: `Kp ${kp.toFixed(1)} (needs ${g.min})`, penalty: 30 };
      return { status: "ok", note: `Kp ${kp.toFixed(1)}`, penalty: 0 };
    }
    default:
      return { status: "unknown", note: `unknown gate ${g.gate}`, penalty: 0 };
  }
}

export function evalGates(gates, ctx) {
  const res = (gates || []).map((g) => ({ gate: g.gate, ...evalGate(g, ctx) }));
  const order = { closed: 4, fail: 3, risk: 2, unknown: 1, ok: 0 };
  const worst = res.reduce((a, r) => (order[r.status] > order[a] ? r.status : a), "ok");
  const penalty = res.reduce((a, r) => a + (r.penalty || 0), 0);
  const note = res.map((r) => r.note).filter(Boolean).join(" · ");
  return { status: worst, penalty, note, results: res };
}

// ---------------------------------------------------------------- ladder
/** Rank plan.ladder for the day. doneEarlier: Set of option ids ticked on an earlier trip day. */
export function rankLadder(plan, ctx, verdict, doneEarlier) {
  const out = [];
  for (const o0 of plan.ladder || []) {
    const o = { ...o0 };
    const g = evalGates(o.gates, ctx);
    if (g.status === "closed") continue;
    if (g.status === "fail" && o.on_fail === "hide") continue;
    let rank = +(o.rank || 0) + g.penalty;
    if (o.weather_rank && verdict in o.weather_rank) rank += +o.weather_rank[verdict];
    if (o.slot === "evening") rank += 40;
    if (o.never) rank = 99;
    let detail = o.detail || "";
    if (g.note) detail += ` · LIVE: ${g.note}.`;
    if (o.never) detail = `${verdict === "DRY" ? "Even dry" : "Rain and wind"}: the worst use of a ${verdict.toLowerCase()} day on this list. ` + detail;
    if (doneEarlier.has(o.id)) { detail = "✓ DONE earlier in the trip. " + detail; rank = 90; }
    o.detail = detail;
    o.gate_status = g.status;
    o._rank = rank;
    delete o.gates; delete o.weather_rank; delete o.on_fail;
    out.push(o);
  }
  out.sort((a, b) => a._rank - b._rank);
  for (const o of out) delete o._rank;
  return out;
}
