---
description: After a trip, compare the plan with what happened and carry the lessons into future trips.
argument-hint: <trip-name>
---

Close out trip `$ARGUMENTS`. Do every step yourself, in this turn.

If `$ARGUMENTS` is empty, use the trip in `trips\` whose dates ended most recently and say which you
chose.

## Steps

1. **Collect.** If `trips\$ARGUMENTS\live\cloudflare.json` exists, run
   `py -3.11 templates\live\deploy.py $ARGUMENTS --pull`. It saves the phone's ticks, trip log and
   re-timed steps to `trips\$ARGUMENTS\live\` as `checks.json`, `log.json` and `overrides.json`.
   Read those with `BRIEF.md`, `ITINERARY.md` and `plan.json`. Ignore log entries that start
   `[rehearsal]`. A file holding only `{}` means nothing was recorded. If the command fails, the
   read failed: say so, and don't treat it as nothing recorded. A file it says it kept is from an
   earlier pull.

2. **Planned vs happened.** Add a closing section `## What happened` to `ITINERARY.md`, one short
   block per day: what was done, what was skipped or swapped, which times moved and by how much, and
   what the weather call was. A step with no tick is **not recorded**, not skipped. Leave the
   original entries as they were.

3. **Ask once.** In a single message, ask the user about the gaps that matter: the best and worst
   part, what they'd cut, and any anchor with no record. If they don't answer, leave it as a gap.

4. **Lessons.** For each thing that went wrong or surprisingly right, decide whether it would change
   the *next* trip. If so, append it to the repo-root `DECISIONS.md` in the format in `AGENTS.md` §2.
   If it changes how a live plan is written, also edit the playbook in `templates\live\SCHEMA.md`,
   without naming the trip, its people or its plans: that file is public.
