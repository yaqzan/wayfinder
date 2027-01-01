# Wayfinder

Wayfinder turns [Claude Code](https://claude.com/claude-code) into a travel researcher. You tell it where you're going,
when, and what you want out of the trip. It researches the place and writes a day-by-day itinerary that says why every
stop is in it.

- **Plan a trip by talking.** `/new-trip lofoten-march` asks about your dates, car, pace, budget and what you hope to
  see, then goes off and does the research.
- **Get past the top-10 lists.** It looks for what residents and repeat visitors say, in the local language too. A place
  that is on every "hidden gems" list loses points for it.
- **See the reasons.** Each stop lists its sources, a score, realistic timing with drive times, and what to do if it's
  closed. What was turned down is kept in its own file, with the reason.
- **Plan around the weather.** For something like the northern lights you get what to check, when to check it, and where
  to go for each forecast.
- **Take it with you.** An optional phone app shows the day's plan against the live forecast.

You need Claude Code, signed in to a plan that includes Opus. There is no server to run and no API key. Research uses a
lot of your Claude usage, see [What it costs](#what-it-costs).

## Install

**Have an agent do it.** Give this to Claude Code, or any coding agent that can run commands on your computer:

```text
Install Wayfinder from https://github.com/yaqzan/wayfinder on this computer. Clone it, then follow
INSTALL.md from the top. Run the check at the end of each step, and stop to ask me where it says to.
```

**Or do it yourself.**

```bash
git clone https://github.com/yaqzan/wayfinder
cd wayfinder
cp LOCAL.example.md LOCAL.md      # then open it and fill in your diet, so you're only asked once
claude --model opus
```

Then type `/new-trip` and a name for the trip, such as `/new-trip lofoten-march`. [INSTALL.md](INSTALL.md) has the
details, and the phone app.

## Using it

Always start Claude Code inside the `wayfinder` folder, with Opus. The three commands exist only there.

| you type | what happens |
|---|---|
| `/new-trip <name>` | It interviews you, writes down your answers as the brief, and starts the research in the same turn. It only stops to ask if something is missing that would make the research wrong, such as the dates |
| `/research <name>` | It runs the research again from the brief, for example after you've changed it |
| `/retro <name>` | After the trip, it compares the plan with what happened and saves the lessons for the next one |

You can also just talk to it: "swap Saturday and Sunday", "find somewhere closer for dinner".

Everything about a trip lands in `trips/<name>/`:

| file | what's in it |
|---|---|
| `ITINERARY.md` | the plan, day by day. It ends with the three weakest points and how to firm them up |
| `REJECTED.md` | every place it turned down, with the score and the reason |
| `BRIEF.md` | your answers. Edit it any time |
| `PLAN.md`, `findings/` | what it set out to look for, and the raw notes |
| `plan.json` | the phone app's version of the plan, if you use the app |

[`trips/example-lofoten/`](trips/example-lofoten/) shows the format. It is made-up example data, so don't travel on it.

Check opening hours and bookings yourself before you go. It works from what it can find on the web, and it marks what it
isn't sure of.

## What it costs

There is nothing to pay beyond your Claude plan, but one trip is a big job for Claude Code. The main session runs on Opus
from start to finish, and at least four Sonnet agents search the web at the same time. How much that takes depends on how
long the trip is and how wide the area. A few days in one place costs far less than two weeks across a country.

If you reach your plan's limit partway through, the notes written so far are still in the trip's folder. If you use
Claude Code with an API key, you pay for all of it by the token.

## How it works

Four agents search at once. Each looks for one kind of evidence and only writes notes:

| agent | looks for | ignores |
|---|---|---|
| `local-voices` | town and club websites, local forums and news, event calendars, in the local language | travel marketing and tourist-board copy |
| `traveler-reports` | first-hand trip reports on forums and personal blogs, including the bad ones | influencers, gifted stays, second-hand praise |
| `maps-miner` | ratings, how many reviews and in which languages, and what's next door | a rating without its numbers |
| `logistics` | drive times by road and season, daylight, closures, where fuel and food run out | summer driving times for a winter trip |

The main session then decides. It scores each place from 0 to 2 on five things: whether locals recommend it, whether it
stays off the usual lists, how recent the evidence is, how well it fits your goals, and whether you can reach it in
time. A place needs 6 out of 10, or a written reason, and two different kinds of source. Two blogs repeating the same
press release count as one. If you say in the brief that you're happy to gamble, it can include a place with a single
source, marked as such.

What it learns goes into `DECISIONS.md`, and the next trip starts from there. The full rules are in
[AGENTS.md](AGENTS.md), and the agents' instructions are in `.claude/agents/`.

## The phone app (optional)

For a trip with fixed times or plans that hang on the weather, `/research` can also put the itinerary in a small web app.
It shows the day's steps, grades the live forecast against your plan, and ranks the alternatives when a day goes wrong.
You open it from your phone's home screen through a private link.

It runs on your own Cloudflare account, and needs Node 22 and Python 3.11. You can look at the example on your computer
without an account: [INSTALL.md](INSTALL.md#4-optional-the-phone-app).

## Your data

| where | what's in it |
|---|---|
| `trips/<name>/` | your trips. Only `example-lofoten` is in git |
| `LOCAL.md` | what is true on every trip: diet, home base, your domain for the phone app |
| `DECISIONS.md` | what earlier trips taught it |
| `trips/<name>/live/` | the phone app's private key and Cloudflare ids |

All of it is gitignored. The research itself runs through Claude, like anything else you do in Claude Code. If you put
the phone app online, that trip's plan is stored in your Cloudflare account.

## Layout

```text
AGENTS.md              the rules every session follows
LOCAL.example.md       copy this to LOCAL.md
.claude/commands/      /new-trip, /research and /retro
.claude/agents/        the four search agents
templates/             the blank brief, and live/ for the phone app
trips/example-lofoten/ the example trip
```

I build this with coding agents. [AGENTS.md](AGENTS.md) is where they start.

## License

MIT
