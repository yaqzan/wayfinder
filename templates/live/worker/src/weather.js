// Upstream data: Open-Meteo per site, SWPC for space weather. Cached at the edge.

const OM_VARS = [
  "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "visibility",
  "wind_direction_10m", "wind_speed_10m", "wind_gusts_10m", "temperature_2m", "apparent_temperature",
  "precipitation_probability", "dew_point_2m",
].join(",");

const SWPC = {
  kp: "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json",
  mag: "https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json",
  spd: "https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json",
  ovation: "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json",
  hemi: "https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt",
  alerts: "https://services.swpc.noaa.gov/products/alerts.json",
  outlook: "https://services.swpc.noaa.gov/text/27-day-outlook.txt",
};

async function get(url, ttl, raw = false) {
  try {
    const r = await fetch(url, { cf: { cacheTtl: ttl, cacheEverything: true }, headers: { "User-Agent": "wayfinder-live/1" } });
    if (!r.ok) return null;
    return raw ? await r.text() : await r.json();
  } catch (e) {
    return null;
  }
}

/** One call for every site. Returns {siteKey: hourly}. */
export async function fetchSky(plan) {
  const keys = Object.keys(plan.sites);
  const lat = keys.map((k) => plan.sites[k].lat).join(",");
  const lon = keys.map((k) => plan.sites[k].lon).join(",");
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${OM_VARS}` +
    `&timezone=${encodeURIComponent(plan.trip.tz)}&forecast_days=7`;
  const d = await get(url, 600);
  const blocks = Array.isArray(d) ? d : d ? [d] : [];
  const out = {};
  keys.forEach((k, i) => { out[k] = (blocks[i] && blocks[i].hourly) || {}; });
  return out;
}

/** Accessor factory: at(date, hour, site) -> {cloud, low, mid, high, vis, wdir, wspd, gust, temp, feels, pop, dew} */
export function accessor(sky, home) {
  const H = sky[home] || {};
  const idx = new Map((H.time || []).map((t, i) => [t, i]));
  const at = (day, hh, site = home) => {
    const Hx = sky[site] || H;
    const i = idx.get(`${day}T${String(hh).padStart(2, "0")}:00`);
    if (i === undefined) return {};
    const g = (k) => (Hx[k] ? Hx[k][i] : null) ?? null;
    return {
      cloud: g("cloud_cover"), low: g("cloud_cover_low"), mid: g("cloud_cover_mid"), high: g("cloud_cover_high"),
      vis: g("visibility"), wdir: g("wind_direction_10m"), wspd: g("wind_speed_10m"), gust: g("wind_gusts_10m"),
      temp: g("temperature_2m"), feels: g("apparent_temperature"), pop: g("precipitation_probability"), dew: g("dew_point_2m"),
    };
  };
  at.days = [...new Set((H.time || []).map((t) => t.slice(0, 10)))].sort();
  return at;
}

/** Summary over local hours h0..h1 (inclusive) at a site; wraps midnight into the next date. */
export function spanWeather(at, day, site, h0, h1) {
  const next = new Date(Date.parse(day + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  const hours = [];
  if (h1 >= h0) for (let h = h0; h <= h1; h++) hours.push([day, h]);
  else {
    for (let h = h0; h <= 23; h++) hours.push([day, h]);
    for (let h = 0; h <= h1; h++) hours.push([next, h]);
  }
  const rows = hours.map(([d, h]) => at(d, h, site)).filter((r) => r && r.cloud !== null && r.cloud !== undefined);
  if (!rows.length) return null;
  const vals = (k) => rows.map((r) => r[k]).filter((v) => v !== null && v !== undefined);
  const mean = (k) => { const v = vals(k); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const max = (k) => { const v = vals(k); return v.length ? Math.max(...v) : null; };
  const min = (k) => { const v = vals(k); return v.length ? Math.min(...v) : null; };
  return {
    pop: mean("pop"), pop_max: max("pop"), cloud: mean("cloud"), cloud_min: min("cloud"), low: mean("low"),
    wind_max: max("wspd"), gust_max: max("gust"), wdir: mean("wdir"), vis_min: min("vis"),
    temp: rows[0].temp, feels: rows[0].feels, n: rows.length,
  };
}

// ---------------------------------------------------------------- space weather
export async function fetchSpace(plan, need) {
  if (!need) return {};
  const [kpf, mag, spd, ov, hemi, alerts, outlook] = await Promise.all([
    get(SWPC.kp, 600), get(SWPC.mag, 300), get(SWPC.spd, 300), get(SWPC.ovation, 300),
    get(SWPC.hemi, 300, true), get(SWPC.alerts, 300), get(SWPC.outlook, 3600, true),
  ]);
  const asObj = (x) => (Array.isArray(x) && x.length && typeof x[x.length - 1] === "object" ? x[x.length - 1] : x && typeof x === "object" ? x : {});
  const m = asObj(mag), s = asObj(spd);
  const kpbin = new Map();
  if (Array.isArray(kpf)) for (const row of kpf) {
    if (row && row.time_tag && row.kp !== null && row.kp !== undefined) {
      const t = Date.parse(row.time_tag.replace(" ", "T") + "Z");
      if (!isNaN(t)) kpbin.set(t, parseFloat(row.kp));
    }
  }
  const home = plan.sites[plan.trip.home];
  return {
    bz: m.bz_gsm ?? null, bt: m.bt ?? null, speed: s.proton_speed ?? null,
    kpbin, ovation: ovation(ov, home), hemi: hemiPower(hemi), alerts: activeAlerts(alerts), outlook: outlook27(outlook),
  };
}

/** Max Kp over the 3-hour bins overlapping [startUTC, endUTC] (ms). */
export function kpOver(kpbin, startUTC, endUTC) {
  let best = null;
  for (const [t, kp] of kpbin) {
    if (t + 3 * 3600000 > startUTC && t < endUTC) best = best === null ? kp : Math.max(best, kp);
  }
  return best;
}

function ovation(d, home) {
  if (!d || !d.coordinates || !home) return {};
  const lonKey = Math.round((home.lon + 360) % 360);
  const col = {};
  for (const [lo, la, p] of d.coordinates) if (Math.abs(lo - lonKey) <= 1) col[la] = Math.max(col[la] || 0, p);
  const l0 = Math.floor(home.lat);
  const here = Math.max(col[l0] || 0, col[l0 + 1] || 0);
  let edge = null;
  const south = home.lat < 0;
  if (!south) { for (let la = 40; la <= 80; la++) if ((col[la] || 0) >= 10) { edge = la; break; } }
  else { for (let la = -40; la >= -80; la--) if ((col[la] || 0) >= 10) { edge = la; break; } }
  return {
    probability_here: here, oval_edge_lat: edge,
    degrees_away: edge !== null ? Math.round(Math.abs(edge - home.lat) * 10) / 10 : null,
    forecast_time: d["Forecast Time"],
  };
}

function hemiPower(txt) {
  const rows = (txt || "").trim().split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.trim().split(/\s+/));
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.length >= 3) {
      const gw = parseFloat(r[2]);
      if (isNaN(gw)) continue;
      const band = gw < 20 ? "quiet" : gw < 50 ? "moderate" : gw < 100 ? "active" : "storm";
      return { gw, band };
    }
  }
  return {};
}

function activeAlerts(d) {
  const out = [];
  if (Array.isArray(d)) for (const a of d.slice(0, 60)) {
    const msg = a.message || "";
    if (/G[1-5]/.test(msg)) {
      const first = msg.split("\n").find((l) => /^(ALERT|WARNING|WATCH|SUMMARY)/.test(l.trim()));
      if (first) out.push({ issued: a.issue_datetime, text: first.trim().slice(0, 150) });
    }
  }
  return out.slice(0, 4);
}

function outlook27(txt) {
  const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  const out = {};
  for (const line of (txt || "").split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p.length >= 5 && MON[p[1]]) {
      const key = `${p[0]}-${String(MON[p[1]]).padStart(2, "0")}-${String(+p[2]).padStart(2, "0")}`;
      out[key] = { f107: parseFloat(p[3]), ap: parseInt(p[4]), kp: p[5] !== undefined ? parseInt(p[5]) : null };
    }
  }
  return out;
}
