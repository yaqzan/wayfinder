# `plan.json` — the live itinerary as data

One file per trip at `trips\<trip-name>\plan.json`. It is the **schedule's source of truth**;
`ITINERARY.md` stays the research document (why each place made the cut, scores, what would make
it wrong). The engine in `templates\live\worker\` renders plan.json on a phone with live weather;
`validate.py` refuses a plan that overlaps, doesn't fit, eats its buffer, or points at sites or
steps that don't exist.

Nothing in here is generated at request time. The architect writes it; the engine only computes
clock times, evaluates gates, and ranks the ladder.

## Top level

```jsonc
{
  "schema": 1,
  "trip": {
    "name": "example-lofoten",          // folder name
    "title": "Lofoten Example",         // app title / home-screen name
    "region": "Lofoten",                // header label
    "tz": "Europe/Oslo",                // IANA zone; all clock times below are local to it
    "days": ["2027-03-12", "2027-03-13", "2027-03-14"],   // consecutive
    "home": "reine",                    // site key: sun/moon are computed here; default weather site
    "day_hours": [9, 17],               // local hours that define "the day" for the day verdict
    "public": false,                    // serve a forecast-only view to unauthenticated visitors
    "domain": "lofoten.example.com",    // optional: a Workers Custom Domain on an existing Cloudflare
                                         // zone, instead of the auto-generated workers.dev URL
    "tripwire": "\\bsurprise\\b|\\bgift\\b"  // optional regex: public payload matching it -> 500.
                                         // Keeps a secret (a surprise, a gift) out of the public view.
  },
  "sites": { ... },        // Sites
  "kit": ["..."],          // packing checklist - see Kit
  "food": [ ... ],         // where to eat, by category - see Food (optional)
  "decisions": [ ... ],    // Locked decisions
  "windows": [ ... ],      // Windows: sky/sea moments decided on the day
  "ladder": [ ... ],       // Ladder: options ranked live against the day
  "log_actions": [ ... ],  // Trip log (optional; defaults provided)
  "days": { "<date>": { ... } }
}
```

## Kit

A tickable packing checklist behind the header **Kit** button, collapsed by default, showing a
done/total count. Ticks persist to KV under `kit:<label>`, so both phones see the same state.

Entries are short - a thing you put in a bag, not a sentence:

| Entry | Renders as |
| --- | --- |
| `"Thermos"` | a tick row |
| `["Studded boots or ice cleats", "Harbour paths and car parks are sheet ice in March."]` | a tick row with a `?` revealing the one-line why |
| `"# Fri Reine 0 degC, wet, windy."` | a note line, no tick - keep these to a couple at the top |

Put the reasoning behind the `?`, never in the label. A tick belongs to the label, so adding,
removing or reordering items is safe mid-packing; rewording a label clears its tick.

## Food

The places worth eating at, behind the header **Food** button: one tab per `cat`, in the order the
categories first appear. Optional; no `food`, no button. It is a reference list, not the schedule: a
meal with a time is still a step.

```jsonc
"food": [
  {"name": "Example Fish Bar",              // required
   "cat": "Seafood",                        // tab; missing = "Other"
   "where": "Reine",                        // short area label beside the name
   "note": "Counter service, closed Mondays. Not booked.",
   "order": "Fish soup",                    // shown as "Order: Fish soup"
   "place": "Example Fish Bar, Reine"}      // Google Maps destination; adds the Navigate button
]
```

## Sites

Every place the weather is read for. One Open-Meteo call fetches all of them; per-site forecasts
are the point (cloud cover routinely differs a lot between sites a short drive apart).

```jsonc
"sites": {
  "reine":  {"name": "Reine",   "lat": 67.93,   "lon": 13.09},
  "hamnoy": {"name": "Hamnøy",  "lat": 67.95,   "lon": 13.13,
             "why": "Open view north over the water, two minutes off the E10.",   // shown when the engine picks it
             "leave": "21:15",                                                     // when to leave home for it
             "no_signal": true}                                                    // no mobile data here - see Offline
}
```

## Days

```jsonc
"days": {
  "2027-03-13": {
    "headline": "Fishing villages by day, the beach at night if it clears.",
    "buffer": 60,            // minutes of slack the whole day must keep; validator enforces
    "late": true,            // day may run past midnight without a warning
    "notes": ["..."],        // free text rendered under the plan
    "steps": [ ... ]
  }
}
```

### Step

```jsonc
{
  "id": "b3",                       // unique within the day; checks persist as "<date>:<id>"
  "kind": "do",                     // do | eat | drive | decide | book | warn | rest
  "title": "Haukland Beach walk: find tonight's aurora spot in daylight",
  "what": "A white-sand beach between mountains ...",   // one line, what the place IS (optional)
  "detail": "Park only in the marked car park ...",

  // WHERE (one of)
  "place": "Haukland Beach, Lofoten" | "68.1980,13.5270",   // Google Maps destination
  "site": "haukland",                                        // a key in sites (maps link + weather)
  "ride": {"lat": 68.15, "lon": 13.61, "nickname": "Leknes Airport", "address": "..."},  // Uber deep link

  // WHEN: the timing model
  "at": "13:30",        // 24h local clock. Give it ONLY on anchors and deliberate pins.
                        // 24h is the MACHINE format and applies to `at`, `sites[].leave` and
                        // `windows[].time` only. Every human-facing string - titles, details,
                        // notes, kit, food, decisions - writes clock times as 12-hour with AM/PM
                        // ("7:37 PM", not "19:37"). The app renders `at` through fmt12 anyway;
                        // the rule exists so hand-written prose matches what the screen shows.
  "anchor": true,       // a fixed appointment: flight, booking, sunset. Never moves.
  "duration": 45,       // minutes on site. Required unless float.
  "travel": 25,         // minutes from the previous step (default 0)
  "float": true,        // untimed reminder ("order the picnics", "if you have a spare hour")

  // SUBSTRUCTURE
  "checks": [["Found the spot you'd stand", "Pick the actual patch of ground in daylight ..."]],
  "opts": [{"id": "fish_cafe", "label": "Harbour fish café (first choice)", "what": "...", "place": "...", "detail": "..."}],

  // LIVE BEHAVIOUR
  "gates": [ {"gate": "wind", "site": "haukland", ...} ],   // Gates: annotates the step LIVE:
  "dynamic": "ladder",     // this step's opts ARE the ladder, ranked for the day
  "window": "sunset"       // this step IS a window slot: its time comes from the window
}
```

**Timing rules (the whole reason this exists):**

1. Steps are served in order. A step with `at` starts then. A step without `at` starts at the
   previous step's end plus its own `travel`.
2. `anchor: true` steps are the only ones that *should* carry `at`. Everything between two anchors
   derives, so slipping a flight re-times the afternoon by editing one number.
3. A non-anchor step may carry `at` as a **pin** (a deliberate "not before" time, e.g. a shop that
   opens at 10). A pin is honoured if it is later than the derived time; earlier is an overlap.
4. **Overlap = error.** A derived start later than the next anchor's `at` fails validation. The
   engine never silently compresses a day.
5. **Buffer.** The sum of slack (gaps before anchors and pins) across the day must be at least the
   day's `buffer`. A day with no slack is a day with no lunch.
6. **Live overrides.** On the day, a step's `at` can be overridden from the phone (a delayed
   flight). Overrides live in KV, apply as pins before derivation, and re-time everything after.
7. Windows bound to a step (`"window": "sunset"`) take their `at` from the computed window time
   minus the window's `arrive` minutes.

## Windows

A window is a moment on the day whose value depends on conditions: sunrise, sunset, aurora, a
boat. The engine grades every window every time, best first. It never decides; it grades.

```jsonc
"windows": [
  {"id": "sunrise", "label": "Sunrise", "grade": "horizon",
   "sites": ["hamnoy"], "time": "sunrise",                  // sunrise | sunset | dark | "HH:MM"
   "arrive": 30, "duration": 45,                            // arrive N min before; on site for
   "run": [["6:15 AM", "Alarm."], ["{time}", "Sunrise."]],  // {time} -> the computed clock time
   "note": "Park only in marked spots."},

  {"id": "aurora", "label": "Aurora", "grade": "aurora",
   "sites": ["hamnoy", "haukland"],                         // clearest sky wins; order breaks ties
   "time": "dark", "span": [21, 1],                         // hours graded, local; wraps midnight
   "kp_go": 5, "kp_best": 6, "bz_trigger": -10,             // thresholds (defaults shown)
   "run": [...], "note": "...",
   "retired_by": "aurora_seen"},                            // a log action that turns it into a photo op

  {"id": "boat", "label": "Sea eagles · boat", "grade": "sea",
   "sites": ["reine"], "time": "11:00", "span": [11, 14],
   "place": "Reine harbour, Lofoten",
   "days": ["Saturday", "Sunday"], "trip_only": true,
   "score_cap": 2,                                          // never outranks a sky window
   "run": [...], "note": "..."}
]
```

Graders (fixed vocabulary):

| grade | reads | verdicts |
| --- | --- | --- |
| `horizon` | cloud, low cloud, visibility at the hour, at the site | BEST / GO / MAYBE / NO / WAIT |
| `aurora` | per-site cloud over the span (clearest wins), SWPC Kp, live Bz, OVATION, hemispheric power, moon | BEST / GO / HOLD / NO / WAIT |
| `sea` | gusts, rain chance, cloud, visibility over the span, at the site | BEST / GO / MAYBE / NO / WAIT |

## Gates

Steps and ladder options declare gates. A gate evaluates to `ok`, `risk`, `fail` or `unknown`
plus a one-line note. Thresholds are the architect's, from the research (a ferry's wind limits
come from the operator's past cancellation reports, not a guess).

```jsonc
{"gate": "rain",       "site": "reine", "hours": [9, 17],
                       "risk": {"pop": 35, "pop_max": 60}, "fail": {"pop": 60, "pop_max": 80}}
{"gate": "wind",       "site": "moskenes", "hours": [9, 16], "risk": 50, "fail": 70, "label": "Ferry"}
{"gate": "visibility", "site": "nusfjord", "hours": [11, 15], "vis_km": 5, "low_cloud": 50, "label": "Fjord fog"}
{"gate": "sea",        "site": "reine", "hours": [11, 14],
                       "risk": {"gust": 45, "pop": 40}, "fail": {"gust": 60, "pop": 60}}
{"gate": "sky",        "site": "haukland", "hour": "sunset", "max_cloud": 60}
{"gate": "kp",         "min": 5}
{"gate": "hours",      "days": ["Saturday", "Sunday"], "closed": ["2027-03-14"]}
```

`rain` without thresholds uses the day-verdict defaults. `hours` is the only gate that can hide
an option outright (closed is closed); everything else annotates and ranks.

**Day verdict.** The engine grades the home site over `day_hours` as DRY / SHOWERY / WASHOUT
using mean *and worst-hour* rain chance (a low daily mean can hide a mid-afternoon front). It is
shown on the day and drives the ladder's `weather_rank`.

## Ladder

The researched fallback set, ranked live. Every trip has one; on a dry-weather trip it is the
"if the plan busts" list.

```jsonc
"ladder": [
  {"id": "henningsvaer", "label": "Henningsvær harbour walk",
   "what": "A fishing village spread over small islands, with drying racks and a working harbour.",
   "place": "Henningsvær, Lofoten", "duration": 180,
   "detail": "About 1 hour 45 min east of Reine ...",
   "gates": [{"gate": "rain", "site": "henningsvaer", "hours": [11, 15]}],
   "on_fail": "sink"},                                       // sink (default) | hide

  {"id": "lofotr", "label": "Lofotr Viking Museum, Borg", "slot": "day",
   "gates": [{"gate": "hours", "days": ["Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"]}],
   "weather_rank": {"DRY": 12, "SHOWERY": 4, "WASHOUT": 1}},   // rank by day verdict; lower = higher

  {"id": "stay_in", "label": "Stay in, try again tomorrow", "slot": "evening"},   // evening options always after day ones

  {"id": "coach_tour", "label": "Coach day tour: only if the car fails", "never": true,
   "detail": "The worst use of any day on this list."}       // stays visible, always last, says so
]
```

Ranking, lowest first: `rank` (default 0) + gate penalties (risk +5, fail +30 or hidden) +
`weather_rank[verdict]`; `slot: "evening"` adds 40; `never` pins to 99; **anything ticked as a
ladder option on an earlier trip day sinks to 90 and is marked done.** Options filtered by
`hours` gates for the day's weekday are removed, not sunk.

## Locked decisions

Rendered at the top of every day. Append; never rewrite history.

```jsonc
"decisions": [
  "Sat: Nusfjord (leave 10:30 AM) unless the boat card says SAIL.",
  {"text": "★ Aurora seen: Sat, Haukland beach.", "retire": ["aurora"]}
]
```

`retire` lists window ids that become photo ops, not decisions, once that decision exists. The
trip log does the same automatically via a window's `retired_by` action.

## Trip log

Buttons per window, one optional note. Defaults: `went`, `detour`, `passed`, `washed`.
Add trip-specific ones:

```jsonc
"log_actions": [{"id": "aurora_seen", "label": "★ Aurora seen here", "style": "star"}]
```

Entries logged in rehearsal are prefixed `[rehearsal]`. After the trip,
`deploy.py <trip-name> --pull` saves the log and the checks to `trips\<trip-name>\live\`.

## Offline

The app opens without signal. Each time it loads online it keeps today, tomorrow and any other day
viewed on the phone, and shows that copy, with the time it was saved, when the server can't be
reached, answers with an error, or takes over 8 seconds (a late answer still replaces it). Ticks, log entries and new times still need signal.

Navigate does not work without data, so mark every site in a dead zone `"no_signal": true`. Its
steps then show their `detail` large, as directions, while offline; `validate.py` refuses such a
step with no `detail`.

## Rehearsal

Until the trip is inside the forecast horizon the app runs on today's real conditions; the next
N forecast days can wear the trip's dates (`Rehearse`). No configuration; the engine derives it
from `trip.days`.

## Playbook — building and deploying a trip's plan.json

For the architect (main session) to follow once `ITINERARY.md` is stable and the trip has been
judged (`AGENTS.md` §8) to need this. Do every step yourself — never hand a step in this list back
to the user as something to run themselves.

1. **Decide it's warranted.** Timed anchors, weather-gated days, or a fallback ladder worth
   ranking live. A trip that is a flat list of open-ended recommendations doesn't need this.

2. **Write `trips\<trip-name>\plan.json`** against the schema above. Translate `ITINERARY.md`
   directly — don't invent content that isn't already researched and sourced there:
   - Every anchor (a booked time, a flight, a fixed reservation) becomes a step with `"at"` and
     `"anchor": true`.
   - Everything between two anchors derives from `travel`/`duration` — don't hand-time it.
   - A "what would make this wrong?" weather dependency becomes a `gates` entry on the relevant
     step (`rain`, `wind`, `visibility`, `sea`, `sky`, `kp`, `hours` — pick the grader that matches
     what the itinerary actually says would ruin it).
   - A decision protocol / swap ladder in the itinerary (e.g. "if it rains, do X instead") becomes
     a top-level `ladder` entry plus a `"dynamic": "ladder"` step on the day(s) it applies to. Gate
     a ladder item to specific weekdays with an `hours` gate if it only makes sense on one day.
   - Named phone numbers, confirmations-to-get, and open gaps from the itinerary become `checks`
     on the step they belong to, not prose notes, so they can be ticked off on the phone.
   - **Every day that leaves base opens with a `"bring"` step** (`"id": "bring"`, `"kind": "book"`,
     `"float": true`, placed first): `checks` of what to wear and what to load before walking out,
     derived from *that day's* steps and forecast — swimsuit and towel for a hot spring, shell when
     rain is in the hourly, warm layer for a summit, passes, offline maps where there's no signal.
     With a car, the car is the day bag: load for every stop, since nobody goes back for the
     swimsuit. Re-derive it whenever the day is reshuffled. `validate.py` warns when it's missing.
   - **Never type coordinates from memory.** Take every site's lat/lon from a geocoder or map
     pin, then run `geocheck.py` (step 4). A site is the *weather point*; give any step whose
     destination is a specific lot, trailhead or address a `place` string too. Navigate uses
     `place` over `site`. (Once, a mountain pass's site sat 25 km down the valley, so Navigate
     dropped the car on an empty stretch of road and the pass forecast was for the wrong height.)
   - **Space meals by hunger, not by opening times:** roughly 4-5 hours apart. Check the gaps again
     every time a day is re-timed. (Once, dinner landed three hours after a late lunch because it
     was set by when the restaurant opened.)
   - **Every restaurant is checked as still in business and open on that weekday** before it goes in
     the plan, alternatives and `food` entries included. A list article is not proof; find a recent
     review, the place's own page or its current hours.
   - **Nothing is booked until the user says so.** A table, ticket or tour they haven't confirmed
     says "not booked" in its title or `detail`, and never reads as held.
   - **No-signal stops get written directions.** Navigate needs data. For any stop in a dead zone
     (mountain passes, park roads), set `"no_signal": true` on the site, and let the step `detail`
     say how to find it without a phone:
     the road sign, the km or landmark, which side, what the lot looks like. And the `bring`
     step for that day leads with "download the offline map area tonight, on wifi".

3. **Pick a domain, don't skip it.** `<domain>` is the Cloudflare zone named in the gitignored
   `LOCAL.md`. No domain in `LOCAL.md` = skip the domain, use workers.dev. Otherwise set
   `trip.domain` to `"<alias>.<domain>"`, where `<alias>` is a short, memorable slug for the
   destination (`lofoten`, `rome`), not the full `trips\` folder name.
   Before deploying, sanity-check it isn't already claimed by another trip:
   `curl -s -o /dev/null -w "%{http_code}" https://<alias>.<domain>`. A 200 from a *different*
   trip's content means pick another slug. If genuinely unsure, ask the user in one line rather
   than silently overwriting a running trip's domain; this is one of the few places in the
   workflow worth a real stop, because the failure mode is destructive, not just narrower.

4. **Validate.** `py -3.11 templates\live\validate.py trips\<trip-name>\plan.json --itinerary
   trips\<trip-name>\ITINERARY.md`. Fix every error; warnings are advisory (they usually mean a
   place name in `plan.json` doesn't exactly match `ITINERARY.md`'s wording — reconcile it, don't
   ignore it blind). Re-run until `0 error(s)`. Then `py -3.11 templates\live\geocheck.py
   trips\<trip-name>\plan.json` and resolve every `OFF` line (fix the coordinates, or confirm
   them on a map when the geocoder hit a centroid or the wrong end of a trail).

5. **Dogfood locally before spending anything real.** `py -3.11 templates\live\deploy.py
   <trip-name> --dev` and hit `http://127.0.0.1:8787/?k=<token from trips\<trip-name>\live\.token>`
   — confirm the page loads, `/api/plan` returns your data, and (if `trip.public` is `false`) a
   request with no `?k=` is refused. Stop the dev server once confirmed.

6. **Deploy for real.** `py -3.11 templates\live\deploy.py <trip-name>`. Needs Cloudflare auth —
   `npx --prefix templates\live\worker wrangler login` once per machine (unset
   `CLOUDFLARE_API_TOKEN` first if one is already set in the environment; wrangler refuses OAuth
   login while a token is present). A sign-in with several accounts also needs
   `CLOUDFLARE_ACCOUNT_ID`; the script lists the ids. On a computer with a cloudflared
   tunnel it uses that tunnel's account without asking. If it stops partway, run it again: it reuses
   the namespace it already made. This is the one step that touches the user's real Cloudflare
   account (creates a KV namespace, deploys a public Worker, claims a subdomain) — say what you're
   about to do before running it unless the user has already approved deploying this trip.

7. **Verify, don't just trust the deploy log.**
   ```
   curl -s -o /dev/null -w "%{http_code}" https://<alias>.<domain>/?k=<token>   # expect 200
   curl -s -o /dev/null -w "%{http_code}" https://<alias>.<domain>/            # expect 404 (public:false) or 200 forecast (public:true)
   ```

8. **Hand back exactly one thing:** the home-screen URL with its token
   (`https://<alias>.<domain>/?k=<token>`) and the one-line instruction: open in Safari, Share →
   Add to Home Screen, then open it once from the icon while online (that saves the offline copy).
   Nothing else about this process is the user's to run.

To update a live plan later (a phone call resolved an open gap, a booking confirmed), edit
`plan.json`, validate again, then `py -3.11 templates\live\deploy.py <trip-name> --push` — pushes
the new plan without redeploying the Worker or touching the domain.

Before reshuffling a day around the weather, pull the forecast again, even if you read it last night,
and tell the user when it was pulled. (Once, a day was rewritten on the previous night's forecast;
a fresh pull overturned two of its decisions.)
