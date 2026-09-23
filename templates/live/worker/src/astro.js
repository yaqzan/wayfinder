// Sun and moon, no dependencies. Ported from an earlier one-off trip server (NOAA sunrise algorithm,
// low-precision lunar position). Good to a minute / a degree, which is all a phone needs.

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** UTC offset in hours for an IANA zone at a given instant. */
export function tzOffsetHours(tz, date) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return (asUTC - date.getTime()) / 3600000;
}

/** Local date string (YYYY-MM-DD) and minutes-since-midnight for "now" in a zone. */
export function localNow(tz, date = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: (+p.hour % 24) * 60 + +p.minute };
}

function dayOfYear(y, m, d) {
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
}

function solar(y, m, d, lat, lon, tzOff, zenith, rising) {
  const N = dayOfYear(y, m, d);
  const lngHour = lon / 15;
  const t = N + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = (M + 1.916 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 282.634) % 360;
  if (L < 0) L += 360;
  let RA = deg(Math.atan(0.91764 * Math.tan(rad(L)))) % 360;
  if (RA < 0) RA += 360;
  RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90;
  RA /= 15;
  const sinDec = 0.39782 * Math.sin(rad(L));
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(rad(zenith)) - sinDec * Math.sin(rad(lat))) / (cosDec * Math.cos(rad(lat)));
  if (cosH > 1 || cosH < -1) return null;
  let H = rising ? 360 - deg(Math.acos(cosH)) : deg(Math.acos(cosH));
  H /= 15;
  const T = H + RA - 0.06571 * t - 6.622;
  let UT = (T - lngHour) % 24;
  if (UT < 0) UT += 24;
  let local = (UT + tzOff) % 24;
  if (local < 0) local += 24;
  return Math.floor(local) * 60 + (Math.round((local % 1) * 60) % 60);
}

/** {sunrise, sunset, dark} as minutes from local midnight (dark = astronomical twilight end). */
export function sunTimes(dateStr, lat, lon, tz) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const off = tzOffsetHours(tz, new Date(Date.UTC(y, m - 1, d, 12)));
  return {
    sunrise: solar(y, m, d, lat, lon, off, 90.833, true),
    sunset: solar(y, m, d, lat, lon, off, 90.833, false),
    dark: solar(y, m, d, lat, lon, off, 108, false),
  };
}

function jd(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

export function moonAltitude(dateUTC, lat, lon) {
  const d = jd(dateUTC) - 2451545.0;
  const L = rad((218.316 + 13.176396 * d) % 360);
  const M = rad((134.963 + 13.064993 * d) % 360);
  const F = rad((93.272 + 13.22935 * d) % 360);
  const lam = L + rad(6.289) * Math.sin(M);
  const beta = rad(5.128) * Math.sin(F);
  const eps = rad(23.439 - 0.0000004 * d);
  const ra = Math.atan2(Math.sin(lam) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps), Math.cos(lam));
  const dec = Math.asin(Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lam));
  const lst = rad((280.46061837 + 360.98564736629 * d) % 360) + rad(lon);
  const H = lst - ra;
  const la = rad(lat);
  return deg(Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)));
}

/** Illumination and whether the moon intrudes on a local-hour span [h0, h1] (wraps midnight). */
export function moonReport(dateStr, lat, lon, tz, span = [22, 2]) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const off = tzOffsetHours(tz, new Date(Date.UTC(y, m - 1, d, 12)));
  const syn = 29.530588853;
  const ref = Date.UTC(2000, 0, 6, 18, 14);
  const mid = Date.UTC(y, m - 1, d, 23, 0) - off * 3600000;
  const age = (((mid - ref) / 86400000) % syn + syn) % syn;
  const illum = ((1 - Math.cos((2 * Math.PI * age) / syn)) / 2) * 100;
  const [h0, h1] = span;
  const len = ((h1 - h0 + 24) % 24) * 60 || 240;
  const start = Date.UTC(y, m - 1, d, h0, 0) - off * 3600000;
  let rise = null, prev = null, peak = -90;
  for (let i = 0; i <= len; i += 10) {
    const t = new Date(start + i * 60000);
    const alt = moonAltitude(t, lat, lon);
    peak = Math.max(peak, alt);
    if (prev !== null && prev < 0 && alt >= 0 && rise === null) {
      const lm = (h0 * 60 + i) % 1440;
      rise = `${String(Math.floor(lm / 60)).padStart(2, "0")}:${String(lm % 60).padStart(2, "0")}`;
    }
    prev = alt;
  }
  const up = peak > 0;
  let verdict;
  if (!up) verdict = "below the horizon all window: sky is properly dark";
  else if (illum < 25) verdict = `up but only ${Math.round(illum)}% lit: negligible skyglow`;
  else if (illum < 50) verdict = `up and ${Math.round(illum)}% lit: will soften faint structure`;
  else verdict = `up and ${Math.round(illum)}% lit: will wash out anything faint`;
  return { illumination: Math.round(illum), up_in_window: up, peak_altitude: Math.round(peak), rises: rise, verdict };
}
