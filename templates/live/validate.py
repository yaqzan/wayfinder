#!/usr/bin/env python3.11
"""Validate a trip's plan.json and print its derived timeline.

    py templates\live\validate.py trips\<name>\plan.json [--itinerary trips\<name>\ITINERARY.md] [--quiet]

Exit 1 on any error. Warnings never block. Python 3.11, stdlib only
(on Windows also `py -3.11 -m pip install tzdata`, which holds the time zones).

The timeline algorithm here is the reference; worker/src/timeline.js mirrors it.
Change both or neither.
"""
import argparse, datetime, json, math, re, sys, zoneinfo

KINDS = {"do", "eat", "drive", "decide", "book", "warn", "rest"}
GATES = {"rain", "wind", "visibility", "sea", "sky", "kp", "hours"}
GRADES = {"horizon", "aurora", "sea"}
WEEKDAYS = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"}
VERDICTS = {"DRY", "SHOWERY", "WASHOUT"}
HHMM = re.compile(r"^([01]?\d|2[0-3]):[0-5]\d$")


class Report:
    def __init__(self):
        self.errors, self.warnings = [], []

    def err(self, where, msg):
        self.errors.append("%s: %s" % (where, msg))

    def warn(self, where, msg):
        self.warnings.append("%s: %s" % (where, msg))


# ---------------------------------------------------------------- solar (NOAA algorithm, mirrors the engine)
def solar(date, lat, lon, tz_offset_h, zenith, rising):
    N = date.timetuple().tm_yday
    lng_hour = lon / 15.0
    t = N + (((6 if rising else 18) - lng_hour) / 24.0)
    M = (0.9856 * t) - 3.289
    L = (M + 1.916 * math.sin(math.radians(M)) + 0.020 * math.sin(math.radians(2 * M)) + 282.634) % 360
    RA = math.degrees(math.atan(0.91764 * math.tan(math.radians(L)))) % 360
    RA += (math.floor(L / 90) * 90) - (math.floor(RA / 90) * 90)
    RA /= 15.0
    sin_dec = 0.39782 * math.sin(math.radians(L))
    cos_dec = math.cos(math.asin(sin_dec))
    cos_h = (math.cos(math.radians(zenith)) - sin_dec * math.sin(math.radians(lat))) / (cos_dec * math.cos(math.radians(lat)))
    if cos_h > 1 or cos_h < -1:
        return None
    H = (360 - math.degrees(math.acos(cos_h))) if rising else math.degrees(math.acos(cos_h))
    T = H / 15.0 + RA - 0.06571 * t - 6.622
    local = ((T - lng_hour) % 24 + tz_offset_h) % 24
    return int(local) * 60 + int(round((local % 1) * 60)) % 60


def sun_minutes(date, lat, lon, tz):
    off = tz.utcoffset(datetime.datetime.combine(date, datetime.time(12))).total_seconds() / 3600.0
    return {"sunrise": solar(date, lat, lon, off, 90.833, True),
            "sunset": solar(date, lat, lon, off, 90.833, False),
            "dark": solar(date, lat, lon, off, 108.0, False)}


# ---------------------------------------------------------------- helpers
def mins(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def clock(m):
    m = m % (24 * 60)
    return "%02d:%02d" % (m // 60, m % 60)


def window_time(win, sun):
    t = win.get("time")
    if t in ("sunrise", "sunset", "dark"):
        return sun.get(t)
    if isinstance(t, str) and HHMM.match(t):
        return mins(t)
    return None


# ---------------------------------------------------------------- timeline (reference implementation)
def derive_timeline(day, windows_by_id, sun, overrides=None):
    """Returns (rows, slack_total). Each row: dict(step, start, end, slack, pinned, derived).
    Times are minutes from local midnight; a day may run past 1440.
    overrides: {step_id: "HH:MM"} applied as pins (live re-timing from the phone)."""
    rows, cursor, slack_total = [], None, 0
    overrides = overrides or {}
    for st in day.get("steps", []):
        if st.get("float"):
            rows.append({"step": st, "start": None, "end": None, "slack": 0, "pinned": False, "derived": False})
            continue
        dur = int(st.get("duration") or 0)
        travel = int(st.get("travel") or 0)
        pin = None
        if st["id"] in overrides:
            pin = mins(overrides[st["id"]])
        elif st.get("window") and st["window"] in windows_by_id:
            w = windows_by_id[st["window"]]
            wt = window_time(w, sun)
            if wt is not None:
                pin = wt - int(w.get("arrive") or 0)
                dur = dur or int(w.get("duration") or 0)
        elif st.get("at"):
            pin = mins(st["at"])
        derived = (cursor + travel) if cursor is not None else None
        if pin is not None and derived is not None and pin < derived - 1439:
            pin += 1440                      # crossed midnight (e.g. 00:30 after a 23:00 step)
        if pin is not None:
            start = pin
            slack = (pin - derived) if derived is not None else 0
            # If the previous step ended AFTER this pinned start, that is an overlap; the row records
            # negative slack and the validator turns it into an error.
        else:
            start = derived if derived is not None else 0
            slack = 0
        end = start + dur
        rows.append({"step": st, "start": start, "end": end, "slack": slack,
                     "pinned": pin is not None, "derived": pin is None})
        if slack > 0:
            slack_total += slack
        cursor = end
    return rows, slack_total


# ---------------------------------------------------------------- validation
def validate(plan, rep, itinerary_text=None):
    if plan.get("schema") != 1:
        rep.err("schema", "expected \"schema\": 1")
    trip = plan.get("trip") or {}
    for k in ("name", "title", "tz", "days", "home"):
        if not trip.get(k):
            rep.err("trip", "missing trip.%s" % k)
    try:
        tz = zoneinfo.ZoneInfo(trip.get("tz", "UTC"))
    except Exception:
        rep.err("trip.tz", "unknown IANA zone %r" % trip.get("tz"))
        tz = zoneinfo.ZoneInfo("UTC")
    sites = plan.get("sites") or {}
    if not sites:
        rep.err("sites", "at least one site is required (the home site)")
    for k, s in sites.items():
        if not isinstance(s, dict) or "lat" not in s or "lon" not in s or "name" not in s:
            rep.err("sites.%s" % k, "needs name, lat, lon")
        if s.get("leave") and not HHMM.match(str(s["leave"])):
            rep.err("sites.%s.leave" % k, "not HH:MM")
    home = sites.get(trip.get("home") or "")
    if trip.get("home") and not home:
        rep.err("trip.home", "%r is not a site" % trip.get("home"))
    dh = trip.get("day_hours", [9, 16])
    if not (isinstance(dh, list) and len(dh) == 2 and 0 <= dh[0] < dh[1] <= 23):
        rep.err("trip.day_hours", "expected [h0, h1] with 0 <= h0 < h1 <= 23")

    # trip days consecutive
    days = trip.get("days") or []
    try:
        ds = [datetime.date.fromisoformat(d) for d in days]
        for a, b in zip(ds, ds[1:]):
            if (b - a).days != 1:
                rep.err("trip.days", "%s -> %s is not consecutive" % (a, b))
    except ValueError as e:
        rep.err("trip.days", str(e))
        ds = []

    # windows
    windows = plan.get("windows") or []
    wids = {}
    for w in windows:
        wid = w.get("id")
        where = "windows.%s" % wid
        if not wid:
            rep.err("windows", "window without id")
            continue
        if wid in wids:
            rep.err(where, "duplicate window id")
        wids[wid] = w
        if w.get("grade") not in GRADES:
            rep.err(where, "grade must be one of %s" % sorted(GRADES))
        for s in w.get("sites") or []:
            if s not in sites:
                rep.err(where, "site %r not in sites" % s)
        if not w.get("sites"):
            rep.err(where, "needs at least one site")
        t = w.get("time")
        if not (t in ("sunrise", "sunset", "dark") or (isinstance(t, str) and HHMM.match(t))):
            rep.err(where, "time must be sunrise|sunset|dark|HH:MM")
        if w.get("grade") in ("aurora", "sea"):
            sp = w.get("span")
            if not (isinstance(sp, list) and len(sp) == 2):
                rep.err(where, "%s grader needs span [h0, h1]" % w["grade"])
        for d in w.get("days") or []:
            if d not in WEEKDAYS:
                rep.err(where, "unknown weekday %r" % d)
        for r in w.get("run") or []:
            if not (isinstance(r, list) and len(r) == 2):
                rep.err(where, "run rows are [time, text]")
        if w.get("retired_by") and not any(a.get("id") == w["retired_by"] for a in plan.get("log_actions") or []):
            rep.warn(where, "retired_by %r is not a declared log action" % w["retired_by"])

    # gates
    def check_gates(where, gates):
        for g in gates or []:
            kind = g.get("gate")
            if kind not in GATES:
                rep.err(where, "unknown gate %r" % kind)
                continue
            if kind in ("rain", "wind", "visibility", "sea", "sky") and g.get("site", trip.get("home")) not in sites:
                rep.err(where, "gate %s: site %r not in sites" % (kind, g.get("site")))
            if kind == "wind":
                if not (isinstance(g.get("risk"), (int, float)) and isinstance(g.get("fail"), (int, float))):
                    rep.err(where, "wind gate needs numeric risk and fail")
                elif g["risk"] >= g["fail"]:
                    rep.err(where, "wind gate: risk must be below fail")
            if kind in ("rain", "sea"):
                for lvl in ("risk", "fail"):
                    if lvl in g and not isinstance(g[lvl], dict):
                        rep.err(where, "%s gate: %s must be an object of thresholds" % (kind, lvl))
            if kind == "visibility" and not ("vis_km" in g or "low_cloud" in g):
                rep.err(where, "visibility gate needs vis_km and/or low_cloud")
            if kind == "sky":
                if g.get("hour") not in ("sunrise", "sunset", "dark") and not (isinstance(g.get("hour"), int) and 0 <= g["hour"] <= 23):
                    rep.err(where, "sky gate hour must be sunrise|sunset|dark|0-23")
            if kind == "kp" and not isinstance(g.get("min"), (int, float)):
                rep.err(where, "kp gate needs min")
            if kind == "hours":
                for d in g.get("days") or []:
                    if d not in WEEKDAYS:
                        rep.err(where, "hours gate: unknown weekday %r" % d)
                for d in g.get("closed") or []:
                    try:
                        datetime.date.fromisoformat(d)
                    except ValueError:
                        rep.err(where, "hours gate: closed date %r not ISO" % d)

    # ladder
    ladder = plan.get("ladder") or []
    lids = set()
    for o in ladder:
        oid = o.get("id")
        where = "ladder.%s" % oid
        if not oid:
            rep.err("ladder", "option without id")
            continue
        if oid in lids:
            rep.err(where, "duplicate ladder id")
        lids.add(oid)
        for k in ("label", "detail"):
            if not o.get(k):
                rep.err(where, "missing %s" % k)
        if not o.get("what"):
            rep.warn(where, "no one-line 'what' (the phone shows it under the label)")
        if o.get("site") and o["site"] not in sites:
            rep.err(where, "site %r not in sites" % o["site"])
        if o.get("on_fail") not in (None, "sink", "hide"):
            rep.err(where, "on_fail must be sink|hide")
        if o.get("slot") not in (None, "day", "evening"):
            rep.err(where, "slot must be day|evening")
        for k in (o.get("weather_rank") or {}):
            if k not in VERDICTS:
                rep.err(where, "weather_rank key %r not in %s" % (k, sorted(VERDICTS)))
        if not o.get("never") and not o.get("duration"):
            rep.warn(where, "no duration; the phone can't say whether it fits the afternoon")
        check_gates(where, o.get("gates"))

    # decisions / log actions
    for i, d in enumerate(plan.get("decisions") or []):
        if isinstance(d, dict):
            if not d.get("text"):
                rep.err("decisions[%d]" % i, "needs text")
            for w in d.get("retire") or []:
                if w not in wids:
                    rep.err("decisions[%d]" % i, "retire: %r is not a window" % w)
        elif not isinstance(d, str):
            rep.err("decisions[%d]" % i, "must be a string or {text, retire}")
    for a in plan.get("log_actions") or []:
        if not (a.get("id") and a.get("label")):
            rep.err("log_actions", "each action needs id and label")

    # days
    pdays = plan.get("days") or {}
    for d in days:
        if d not in pdays:
            rep.err("days", "trip day %s has no plan" % d)
    for d in pdays:
        if d not in days:
            rep.err("days.%s" % d, "not in trip.days")

    ladder_steps = 0
    for d, day in pdays.items():
        where = "days.%s" % d
        try:
            date = datetime.date.fromisoformat(d)
        except ValueError:
            continue
        weekday = date.strftime("%A")
        if not day.get("headline"):
            rep.warn(where, "no headline")
        steps = day.get("steps") or []
        if not steps:
            rep.err(where, "no steps")
        ids = set()
        anchors_in_day = 0
        for st in steps:
            sid = st.get("id")
            sw = "%s.%s" % (where, sid)
            if not sid:
                rep.err(where, "step without id: %r" % st.get("title"))
                continue
            if sid in ids:
                rep.err(sw, "duplicate step id")
            ids.add(sid)
            if st.get("kind") not in KINDS:
                rep.err(sw, "kind must be one of %s" % sorted(KINDS))
            if not st.get("title"):
                rep.err(sw, "missing title")
            if st.get("at") and not HHMM.match(str(st["at"])):
                rep.err(sw, "at must be HH:MM (24h)")
            if st.get("anchor") and not st.get("at") and not st.get("window"):
                rep.err(sw, "anchor without at")
            if not st.get("float") and not st.get("window") and "duration" not in st:
                rep.err(sw, "timed step needs duration (0 is fine for decide/warn) or float: true")
            if st.get("site") and st["site"] not in sites:
                rep.err(sw, "site %r not in sites" % st["site"])
            if (sites.get(st.get("site")) or {}).get("no_signal") and not st.get("detail"):
                rep.err(sw, "site %r has no_signal: detail must say how to find it without a phone" % st["site"])
            if st.get("window"):
                if st["window"] not in wids:
                    rep.err(sw, "window %r not declared" % st["window"])
                elif st.get("at"):
                    rep.warn(sw, "at is ignored: time comes from window %r" % st["window"])
            if st.get("dynamic"):
                if st["dynamic"] != "ladder":
                    rep.err(sw, "dynamic must be \"ladder\"")
                ladder_steps += 1
                if not ladder:
                    rep.err(sw, "dynamic ladder step but the plan has no ladder")
            for c in st.get("checks") or []:
                if not (isinstance(c, list) and 1 <= len(c) <= 2):
                    rep.err(sw, "checks are [label] or [label, why]")
            oids = set()
            for o in st.get("opts") or []:
                if not o.get("label"):
                    rep.err(sw, "option without label")
                if o.get("id"):
                    if o["id"] in oids:
                        rep.err(sw, "duplicate option id %r" % o["id"])
                    oids.add(o["id"])
            check_gates(sw, st.get("gates"))
            if st.get("anchor") and st.get("at"):
                m = mins(st["at"])
                if 9 * 60 <= m <= 22 * 60:
                    anchors_in_day += 1
        if anchors_in_day > 2:
            rep.warn(where, "%d fixed anchors between 09:00 and 22:00: a packed day. One per half-day is the rule." % anchors_in_day)

        # timeline
        if home:
            sun = sun_minutes(date, home["lat"], home["lon"], tz)
        else:
            sun = {}
        rows, slack = derive_timeline(day, wids, sun)
        prev_end = None
        for r in rows:
            st = r["step"]
            sw = "%s.%s" % (where, st.get("id"))
            if r["start"] is None:
                continue
            if r["slack"] < 0:
                rep.err(sw, "OVERLAP: %s starts at %s but the previous step (+travel) runs to %s (%d min short)"
                        % (st["id"], clock(r["start"]), clock(r["start"] - r["slack"]), -r["slack"]))
            if prev_end is not None and r["start"] < prev_end and not r["pinned"]:
                rep.err(sw, "starts before the previous step ends")
            prev_end = r["end"]
        buffer = int(day.get("buffer") or 0)
        if slack < buffer:
            rep.err(where, "buffer: day keeps %d min of slack, needs %d" % (slack, buffer))
        if rows and rows[-1]["end"] and rows[-1]["end"] > 24 * 60 and not day.get("late"):
            rep.warn(where, "day runs past midnight (%s); set \"late\": true if that's intended" % clock(rows[-1]["end"]))
        # a day that leaves base needs a "bring" step: what to wear and load before walking out
        timed = [st for st in steps if not st.get("float")]
        if timed and not any(st.get("id") == "bring" for st in steps):
            rep.warn(where, "no \"bring\" step: what to wear and pack before leaving base today")
        # a day with a weather-gated timed step should have a ladder step or a weather-proof option
        gated = any(st.get("gates") and not st.get("float") for st in steps)
        if gated and not any(st.get("dynamic") == "ladder" for st in steps):
            rep.warn(where, "has weather-gated steps but no ladder step: where does a washout go?")
        # windows that fall inside an anchored step
        for wid, w in wids.items():
            if w.get("grade") != "horizon":
                continue                     # only moment-windows; spans (aurora, sea) are graded, not scheduled
            if w.get("days") and weekday not in w["days"]:
                continue
            wt = window_time(w, sun)
            if wt is None:
                continue
            for r in rows:
                st = r["step"]
                if r["start"] is None or not st.get("anchor") or st.get("window") == wid:
                    continue
                if r["start"] <= wt < r["end"]:
                    rep.warn("%s.%s" % (where, st["id"]), "anchored step spans the %s window (%s)" % (wid, clock(wt)))

    if ladder and not ladder_steps:
        rep.warn("ladder", "declared but no day has a \"dynamic\": \"ladder\" step to show it")

    # itinerary cross-check (soft): every place-bearing step should be findable in ITINERARY.md
    if itinerary_text:
        low = itinerary_text.lower()
        for d, day in pdays.items():
            for st in day.get("steps") or []:
                ref = st.get("ref") or (st.get("place") if st.get("place") and not re.match(r"^-?\d", st["place"]) else None)
                if not ref:
                    continue
                key = " ".join(ref.split(",")[0].strip().lower().split()[:2])
                if key and key not in low:
                    rep.warn("days.%s.%s" % (d, st["id"]), "%r not found in ITINERARY.md: is it researched?" % key)


def print_timeline(plan, tz):
    sites = plan.get("sites") or {}
    home = sites.get((plan.get("trip") or {}).get("home") or "")
    wids = {w["id"]: w for w in plan.get("windows") or [] if w.get("id")}
    for d, day in (plan.get("days") or {}).items():
        try:
            date = datetime.date.fromisoformat(d)
        except ValueError:
            continue
        sun = sun_minutes(date, home["lat"], home["lon"], tz) if home else {}
        rows, slack = derive_timeline(day, wids, sun)
        suns = "  ".join("%s %s" % (k, clock(v)) for k, v in sun.items() if v is not None)
        print("\n%s %s  (%s)  slack %d/%d min" % (date.strftime("%a"), d, suns, slack, int(day.get("buffer") or 0)))
        for r in rows:
            st = r["step"]
            if r["start"] is None:
                print("   --:--  --:--          %-6s %s" % (st.get("kind", ""), st.get("title", "")[:70]))
                continue
            mark = "A" if st.get("anchor") else ("P" if r["pinned"] else " ")
            sl = ("+%d" % r["slack"]) if r["slack"] > 0 else ("%d!" % r["slack"] if r["slack"] < 0 else "")
            print("  %s%s  %s  %5s  %-6s %s" % (mark, clock(r["start"]), clock(r["end"]), sl, st.get("kind", ""), st.get("title", "")[:70]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("plan")
    ap.add_argument("--itinerary")
    ap.add_argument("--quiet", action="store_true", help="errors and warnings only, no timeline")
    a = ap.parse_args()
    if not zoneinfo.available_timezones():
        print("Python has no time zone data (normal on Windows). Install it once: py -3.11 -m pip install tzdata")
        return 1
    try:
        plan = json.load(open(a.plan, encoding="utf-8"))
    except Exception as e:
        print("cannot read plan: %s" % e)
        return 1
    it = open(a.itinerary, encoding="utf-8").read() if a.itinerary else None
    rep = Report()
    validate(plan, rep, it)
    try:
        tz = zoneinfo.ZoneInfo(plan["trip"]["tz"])
    except Exception:
        tz = zoneinfo.ZoneInfo("UTC")
    if not a.quiet and not rep.errors:
        print_timeline(plan, tz)
    for w in rep.warnings:
        print("WARN  " + w)
    for e in rep.errors:
        print("ERROR " + e)
    print("\n%d error(s), %d warning(s)" % (len(rep.errors), len(rep.warnings)))
    return 1 if rep.errors else 0


if __name__ == "__main__":
    sys.exit(main())
