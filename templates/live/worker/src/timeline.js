// Mirror of templates/live/validate.py derive_timeline(). Change both or neither.

export const mins = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};

export const clock = (m) => {
  m = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export const fmt12 = (m) => {
  if (m === null || m === undefined) return null;
  m = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function windowTime(win, sun) {
  const t = win && win.time;
  if (t === "sunrise" || t === "sunset" || t === "dark") return sun[t] ?? null;
  if (typeof t === "string" && HHMM.test(t)) return mins(t);
  return null;
}

/**
 * @param day        plan.days[date]
 * @param windows    {id: window}
 * @param sun        {sunrise, sunset, dark} minutes
 * @param overrides  {stepId: "HH:MM"} live pins from the phone
 * @returns {rows: [{step, start, end, slack, pinned, derived}], slack}
 */
export function deriveTimeline(day, windows, sun, overrides = {}) {
  const rows = [];
  let cursor = null, slackTotal = 0;
  for (const st of day.steps || []) {
    if (st.float) {
      rows.push({ step: st, start: null, end: null, slack: 0, pinned: false, derived: false });
      continue;
    }
    let dur = +(st.duration || 0);
    const travel = +(st.travel || 0);
    let pin = null;
    if (overrides[st.id]) pin = mins(overrides[st.id]);
    else if (st.window && windows[st.window]) {
      const w = windows[st.window];
      const wt = windowTime(w, sun);
      if (wt !== null) {
        pin = wt - +(w.arrive || 0);
        dur = dur || +(w.duration || 0);
      }
    } else if (st.at) pin = mins(st.at);
    const derived = cursor !== null ? cursor + travel : null;
    if (pin !== null && derived !== null && pin < derived - 1439) pin += 1440;
    let start, slack;
    if (pin !== null) {
      start = pin;
      slack = derived !== null ? pin - derived : 0;
    } else {
      start = derived !== null ? derived : 0;
      slack = 0;
    }
    const end = start + dur;
    rows.push({ step: st, start, end, slack, pinned: pin !== null, derived: pin === null });
    if (slack > 0) slackTotal += slack;
    cursor = end;
  }
  return { rows, slack: slackTotal };
}
