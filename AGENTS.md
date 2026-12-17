# Wayfinder

Governs every session in this repository. Read this file before doing anything else, then
`LOCAL.md` if it exists (your standing facts; gitignored, shape in `LOCAL.example.md`).

**Public repo (github.com/yaqzan/wayfinder).** Trips (`trips/*` except `example-lofoten`),
`DECISIONS.md` and `LOCAL.md` are gitignored and never committed: personal names, plans and
surprises live there. Tracked files carry no real trip, person or domain. Pre-2026-09-23 history
(including every trip) is in private `yaqzan/wayfinder-archive`.

## 0. Standing facts

True on every trip, in every session. Do not re-ask, do not re-derive, do not leave as `TBD`.

- **`LOCAL.md` facts are standing facts** (diet, live-app domain, home base): same rules as
  this section.

- **Do the work; never hand the work back.** Never end a turn by telling the user to type the next
  slash command, run a script, or invoke a subagent themselves — do it yourself, same turn. The
  commands in `.claude\commands\` are entry points, not a relay for the user to run leg by leg.

  A missing detail is a reason to **state an assumption and proceed**, not to stop. Stop and ask
  only when proceeding would make the research *wrong*, not merely narrower — wrong region, wrong
  dates, a missing hard constraint. Otherwise it's either a question for a gatherer or an
  assumption to write down. When in doubt, research wide and let a later answer narrow the set.

## 1. Project purpose

Wayfinder is a reusable agentic research harness, not a codebase. Given a location and goals, it
produces a deeply researched, locally-grounded itinerary surfacing how a place actually lives,
not the staged version shown to tourists. The value is **discrimination, not retrieval** —
believing less, triangulating harder, rejecting most of what the web offers.

## 2. Workflow

The shape of a trip, not a fixed sequence — use judgment on ordering/looping/concurrency as long
as these artifacts end up right:

- **Brief.** Each trip lives in `trips\<trip-name>\`, starting from `BRIEF.md` (`/new-trip <name>`
  or by hand from `templates\BRIEF-template.md`).
- **Plan and dispatch.** On `/research <name>`, the architect (main session) reads the brief,
  writes a research plan to `trips\<trip-name>\PLAN.md`, and dispatches subagents with
  trip-specific instructions derived from the brief. Parallelize gathering where subagents don't
  depend on each other's findings.
- **Gathering.** Subagents write raw findings to `trips\<trip-name>\findings\<agent-name>.md`.
  They gather; the architect decides — a subagent never writes the itinerary.
- **Synthesis.** The architect triangulates findings against the scoring rubric (§3, fixed),
  records rejected candidates + why in `trips\<trip-name>\REJECTED.md`, and writes the deliverable
  to `trips\<trip-name>\ITINERARY.md`. If synthesis exposes a gap, loop back to gathering rather
  than guessing.
- **Learning.** Material judgment calls — rubric changes, new discrimination heuristics — get
  logged in the repo-root `DECISIONS.md` so future trips inherit them. It is local (gitignored);
  create it on the first decision. Entry shape: `### <date> — <title>`, then **Decision:**,
  **Rationale:**, **Revisit when:**.

§3 (rubric), §4 (triangulation), and §7 (`ITINERARY.md` output contract) are fixed — they keep
scores and entries comparable across trips. How you get there isn't.

Once `ITINERARY.md` is stable, decide (§8) whether the trip warrants a live `plan.json`.

`trips\example-lofoten\` is the one tracked trip: example data showing the shape. Every other
trip folder is gitignored.

Trip layout:

```
trips\<trip-name>\
├── BRIEF.md
├── PLAN.md
├── findings\
│   ├── local-voices.md
│   ├── traveler-reports.md
│   ├── maps-miner.md
│   └── logistics.md
├── REJECTED.md
├── ITINERARY.md
└── plan.json         (optional — see §8, live itinerary app)
```

## 3. Scoring rubric

The architect scores **every** candidate 0–2 on each of five axes (0 = absent/contrary evidence,
1 = partial/weak, 2 = strong). Max 10.

**Keep candidates scoring ≥ 6.** Anything kept below 6 needs a written justification in the
itinerary entry.

| Axis | 0 | 1 | 2 |
| --- | --- | --- | --- |
| **Local signal** | Only travel media | Ambiguous or second-hand local mention | Recommended by residents or people with sustained local ties — named forum users, local blogs, "I live here" comments |
| **Anti-listicle** | Fixture of mainstream roundups | Appears in one or two mainstream pieces | Absent from major travel publications and top-10 SEO posts |
| **Recency** | No evidence within ~4 years | Evidence 2–4 years old, or contradictory | Evidence from the last ~2 years that it still exists, is open, and hasn't been discovered/overrun |
| **Goal fit** | Generic appeal only | Partially serves a brief goal | Directly serves a specific goal named in the brief |
| **Feasibility** | Not reachable as planned | Reachable but strains the day | Comfortably reachable given the brief's dates, vehicle, season, daylight, and pace |

- Appearing on many "hidden gems" lists is **negative evidence** on anti-listicle, not neutral.
  Score 0 and say so.
- Goal fit is scored against the brief's actual goals, including soft/experience goals. "Nice
  place" is not goal fit.
- Feasibility is scored after the logistics agent reports, not guessed.

## 4. Triangulation rule

**No place enters the itinerary on a single source type.** Minimum **two independent source
types** — e.g. a local forum mention *plus* maps-data corroboration, or a local-language blog
*plus* a first-person trip report.

Exception: the brief explicitly permits speculative picks — those enter flagged as speculative,
with the single source named and the risk stated in the entry.

Two sources of the *same* type are not triangulation. Two sources sharing an upstream origin are
not independent (see same-phrase detection below).

## 5. Adversarial rigor rules

- **Findings are claims, not facts.** For each anchor of the itinerary, ask "what would make this
  wrong?" and record the answer in `ITINERARY.md`.
- **Same-phrase detection.** Near-identical wording across sources means a shared upstream source
  — count as **one** source, note the shared phrasing.
- **Rating/review-count heuristic.** High rating with low review count (roughly ≥ 4.6 with < 200
  reviews) is a strong local-favorite signal. High rating with a huge review count means tourist
  infrastructure — fine as a logistics anchor, not a "behind the scenes" pick.
- **Never pad.** A shorter itinerary of verified places beats a full one of plausible guesses.
  State gaps as gaps, explicitly, in the itinerary.
- **Distrust search.** Web search in this domain is SEO-saturated. Prefer forum threads,
  local-language sources, municipal/community sites, and named individuals over aggregators.

## 6. Model policy

- **Main session (architect):** Opus minimum. Use Fable if available and the trip is high-stakes.
  Planning, triangulation, scoring, and final synthesis all happen here.
- **Subagents (gatherers):** pinned to `model: sonnet` in frontmatter. **Do not override
  downward.** Never route gathering to Haiku — cleverness at the top can't recover signal
  destroyed at the bottom. If a gatherer's model changes, it must go upward, logged in
  `DECISIONS.md`.

## 7. Output contract — `ITINERARY.md`

Day-by-day structure. Every entry carries, without exception:

1. **What it is** — one or two sentences, concrete.
2. **Why it made the cut** — corroborating sources (named, with source types), rubric score
   broken out by axis.
3. **Realistic timing** — arrival window, time on site, drive time from the previous entry, with
   the logistics agent's road/season penalty applied.
4. **Fallback** — what to do instead if it's closed, full, or a bust.
5. **Seasonal / weather dependency** — stated plainly, or "none".

Additionally:

- Each day's **anchors** carry a "what would make this wrong?" note.
- **Weather-dependent goals** (e.g. aurora viewing) get a **decision protocol**, never a fixed
  commitment: what to check (named forecast sources), when to check it, condition-keyed shortlist
  of alternatives.
- Gaps and low-confidence stretches are labelled as such in place, not smoothed over.

## 8. Live itinerary app (optional) — `plan.json`

`ITINERARY.md` stays the research document. For a trip with weather-gated moments, timed
anchors, or a fallback ladder worth ranking live on a phone, also write `trips\<trip-name>\
plan.json` against the schema in `templates\live\SCHEMA.md` and deploy it with `templates\live\
deploy.py <trip-name>` (validates, provisions a Cloudflare KV namespace, and prints a token-gated
home-screen URL). `templates\live\validate.py` catches overlaps, buffer violations and steps that
reference undefined sites before anything deploys — run it, fix errors, then deploy.

Build this once ITINERARY.md is stable; re-run `deploy.py <trip-name> --push` to update the live
plan without redeploying the Worker. Skip it for a trip with no timed anchors or weather
dependencies — a static itinerary doesn't need a live engine.

Give it a home-screen URL on the domain named in `LOCAL.md`, not the auto-generated `workers.dev`
one — set `trip.domain` to `"<short-slug>.<that domain>"`. No domain in `LOCAL.md` = use
`workers.dev`. Follow the numbered playbook
at the bottom of `templates\live\SCHEMA.md` for the full sequence (write, pick a domain, validate,
dogfood locally, deploy, verify) — it is the authoritative step list; this section is only the
pointer to it.
