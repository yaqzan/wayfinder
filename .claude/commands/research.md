---
description: Run the full research loop for a trip — plan, dispatch gatherers, triangulate, score, and write the itinerary.
argument-hint: <trip-name>
---

Run the full research workflow for trip `$ARGUMENTS`, exactly as defined in `CLAUDE.md`.

If `$ARGUMENTS` is empty, look in `trips\` — if exactly one trip has a `BRIEF.md` and no
`ITINERARY.md`, use it and say which you chose. If there are several, list them and ask.

You are the architect. You are running on Opus or better; if you are not, say so and stop.

## Steps

1. **Read.** Read `CLAUDE.md`, plus `LOCAL.md` and `DECISIONS.md` if present (the heuristics from previous trips apply to
   this one), and `trips\$ARGUMENTS\BRIEF.md`. If the brief has unresolved `TBD` fields that
   materially affect research, ask about those first.

2. **Plan.** Write `trips\$ARGUMENTS\PLAN.md`: the geographic scope and sub-areas, the goal
   categories derived from the brief, the specific questions each subagent must answer, the search
   languages, known unknowns, and what a successful research pass would produce. This is the
   contract the subagent instructions are derived from.

3. **Dispatch — all four in parallel, in a single message.** Send `local-voices`,
   `traveler-reports`, `maps-miner` and `logistics` together. Each gets trip-specific instructions
   derived from the brief and plan: the exact region, dates, goals in the brief's own words, the
   vehicle and pace constraints, the languages to search, the hard exclusions, and its own output
   path `trips\$ARGUMENTS\findings\<agent-name>.md`. Do not send generic instructions — a gatherer
   given a vague brief returns vague findings, and no amount of synthesis recovers that.

   `logistics` needs a candidate set. Either dispatch it in the same wave scoped to the region,
   routes, daylight, closures and weather protocols, then re-dispatch it against the confirmed
   candidate list once the other three report; or dispatch it in the same wave with the brief's
   anchor points and re-run it on the shortlist. Say which you did.

4. **Triangulate.** Read all four findings files. Apply, from `CLAUDE.md`: the two-independent-
   source-types rule, same-phrase detection (near-identical wording = one source), and the
   rating/review-count heuristic. Collapse duplicate candidates across agents. Treat every finding
   as a claim.

5. **Score.** Score every candidate 0–2 on each of the five rubric axes. Keep ≥ 6. Anything kept
   below 6 carries a written justification.

6. **Write `trips\$ARGUMENTS\REJECTED.md`.** Every rejected candidate with its score and the
   specific reason — single-sourced, listicle fixture, negative evidence found, infeasible in the
   daylight window, out of season. This file is as valuable as the itinerary: it is the record of
   what the system discriminated against, and it stops the next session re-researching dead ends.

7. **Write `trips\$ARGUMENTS\ITINERARY.md`** to the output contract in `CLAUDE.md` §7: day-by-day;
   every entry with what it is, why it made the cut (sources + rubric score), realistic timing
   including drive times, a fallback, and seasonal/weather dependency. Each day's anchors get a
   "what would make this wrong?" note. Weather-dependent goals get the decision protocol, not a
   fixed commitment. Do not pad — state gaps as gaps.

8. **Self-critique.** End your response (and a closing section of `ITINERARY.md`) with the **three
   weakest links** in this itinerary — the entries or assumptions most likely to fail — and, for
   each, what specifically would strengthen it: a source type not yet consulted, a phone call to
   make, a booking to confirm, a condition to re-check closer to the date.

9. **Log.** If anything material was learned — a new discrimination heuristic, a rubric adjustment,
   a source type that proved reliable or worthless — append it to the repo-root `DECISIONS.md` in
   the existing format so future trips inherit it.

10. **Live app (§8).** If the trip has timed anchors, weather-gated moments, or a fallback ladder
    worth ranking live, follow the numbered playbook at the bottom of `templates\live\SCHEMA.md`
    end to end yourself: write `plan.json`, pick and sanity-check a `<slug>.<domain from LOCAL.md>` domain,
    validate, dogfood locally with `--dev`, deploy for real, then verify the live URL with curl
    before handing it back. Do not hand any step in that playbook to the user to run themselves —
    the one exception the playbook itself calls out is saying what you're about to deploy before
    the real Cloudflare deploy, unless already approved. Skip the whole thing and say why if the
    trip is static enough not to need it.
