# Wayfinder

A Claude Code agent kit that turns a destination and a set of goals into a triangulated,
locally-grounded travel itinerary.

Every "hidden gems" article is content marketing, and the places in it are neither hidden
nor gems. I wanted a system that treats the travel web as adversarial by default: nothing
enters an itinerary on one source, and appearing in a top-10 roundup counts against a
place, not for it. Wayfinder isn't really a codebase. It's a constitution, four subagent
prompts, and two slash commands that turn Claude Code into a research team for one trip
at a time.

## Two commands

`/new-trip <name>` scaffolds `trips/<name>/` and interviews you for a brief: dates,
party, vehicle, pace, budget, lodging, food curiosity, and goals. It pushes specifically
for experience goals ("see the working coastline, not the photographed one") alongside
fixed anchor events, because people under-report the former and it's the strongest input
to the scoring rubric. It never hands the interview back to you as a form to fill in
later: once the brief has no blocking gaps, it runs `/research` itself, in the same turn,
stating whatever assumptions it proceeded on.

`/research <name>` runs the loop end to end: write a plan, dispatch the four gatherers in
parallel with trip-specific instructions, triangulate what they return, score every
candidate, log the rejects, and write the day-by-day itinerary. It ends with the three
weakest links in the plan and what would strengthen each one, because an itinerary that
doesn't name its own soft spots is overclaiming.

## The gatherers

Four Sonnet subagents run in parallel, each scoped to one kind of evidence and told
explicitly what to throw out.

| Agent | Hunts | Refuses |
| --- | --- | --- |
| `local-voices` | Regional and municipal sites, local-language forums, hobby and club pages, event calendars: what locals tell each other, searched in the destination's own language(s) | Anything that reads as travel content marketing: affiliate links, top-10 structure, tourism-board copy dressed as a local blog |
| `traveler-reports` | First-person trip reports on Reddit, forums, and activity communities, weighted toward residents and repeat visitors, searched explicitly for negative evidence | Influencer posts, affiliate/gifted-stay content, and secondhand enthusiasm passed off as a trip report |
| `maps-miner` | Rating and review-count profiles, review-language mix, and what's physically near a candidate, as structural corroboration | A verdict without the numbers behind it; treats a bakery next to a coach park differently from one next to a fish plant |
| `logistics` | Drive times with road and season penalties, daylight windows, closures, fuel/food/lodging deserts, and condition-keyed decision protocols for weather-dependent goals | Picking a spot itself, or a summer-tarmac estimate presented as a winter reality |

Each gatherer writes raw findings to its own file under `trips/<name>/findings/` and
never touches the itinerary, rejection log, or rubric. Gathering and deciding are
different jobs.

The architect, the main session run on Opus, is the only one that scores. Every
candidate gets 0-2 on five fixed axes: local signal, anti-listicle, recency, goal fit,
feasibility. A place needs two independent source types to enter the itinerary at all,
with same-upstream-origin detection so two blogs quoting one press release don't count
twice, and a rating with thousands of reviews reads as tourist infrastructure rather than
a local pick. Every rejected candidate is logged with its score and the specific reason
in `REJECTED.md`, which is as much the point of a research pass as the itinerary is.
Material judgment calls compound in `DECISIONS.md`, so trip six inherits what trips one
through five already learned. That log is yours: it's gitignored, and the first decision creates it.

`.claude/` holds the guidance I give Claude Code when it works in this repo: the four
gatherer prompts under `.claude/agents/`, `/new-trip` and `/research` under
`.claude/commands/`, and `CLAUDE.md` as the constitution everything else derives from. I
develop with agents heavily, and these files are the project's memory.

## Start a trip

You need [Claude Code](https://claude.com/claude-code) and a plan that can run Opus. Nothing else
for research: no server, no API key.

```bash
git clone https://github.com/yaqzan/wayfinder
cd wayfinder
cp LOCAL.example.md LOCAL.md    # optional: your standing facts (diet, domain, home base)
claude --model opus
/new-trip lofoten-march
```

`trips/example-lofoten/` shows what the pieces look like: a brief, a sample itinerary entry, and a
`plan.json` for the live app. It's example data, not researched advice.

## Your data

Everything personal stays on your machine and out of git:

| file | what it is |
|---|---|
| `trips/<name>/` | every trip you plan (only `example-lofoten` is tracked) |
| `DECISIONS.md` | the heuristics your trips have taught the harness |
| `LOCAL.md` | standing facts every session reads: diet, live-app domain, home base |
| `trips/<name>/live/` | the live app's access token and Cloudflare ids |

## Live itinerary app (optional)

For a trip with weather-gated moments or timed anchors, `/research` can also write a `plan.json`
and deploy it as a small Cloudflare Worker you add to your phone's home screen. It grades live
forecasts against your plan and ranks the fallbacks. You need Node 18+ and Python 3.11.

```bash
npm --prefix templates/live/worker ci
python templates/live/validate.py trips/example-lofoten/plan.json
python templates/live/deploy.py example-lofoten --dev    # runs locally on 127.0.0.1:8787
```

A real deploy (`deploy.py <trip>`) needs a Cloudflare account (`npx wrangler login` or
`CLOUDFLARE_ACCOUNT_ID`). It creates a KV namespace and a token-gated Worker, on a subdomain of the
domain in `LOCAL.md` if you set one. The full playbook is at the end of `templates/live/SCHEMA.md`.

## Layout

```
CLAUDE.md              governs every session in this repo
LOCAL.example.md       shape of your LOCAL.md
.claude/agents/        the four gatherer prompts
.claude/commands/      /new-trip and /research
templates/             BRIEF-template.md, live/ (plan.json schema, validator, Worker)
trips/example-lofoten/ example trip
```

## License

MIT
