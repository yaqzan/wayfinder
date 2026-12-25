# Installing Wayfinder

Written so that a coding agent can follow it from top to bottom, and a person can too. Each step ends with a check.
Don't go on until it passes.

Wayfinder is a folder of instructions for Claude Code. There is nothing to build or keep running. Steps 1 to 3 are the
whole install, and step 4 is an optional phone app.

**If you are an agent, first:**

- Work in the folder you cloned. Everything personal belongs in `LOCAL.md`, `DECISIONS.md` and `trips/`, which are
  gitignored. Don't put the user's details in tracked files.
- `AGENTS.md` holds the rules for planning a trip. They apply to the session that plans one. While you install, follow
  this file.
- **Ask user** marks a step that needs their answer, their account or their hands. Do the rest without asking.
- Don't start a trip yourself. `/new-trip` and the four search agents only load when Claude Code starts inside this
  folder, and research uses a lot of the user's Claude usage. Step 3 hands over to them.

## 1. Check what's there

| need | check | if it's missing |
|---|---|---|
| Git | `git --version` | https://git-scm.com/downloads |
| Claude Code, recent | `claude --version` | https://claude.com/claude-code. If it's old, `claude update` |
| A Claude plan that includes Opus | **Ask user** | Without Opus, `/research` stops and says so |

Node and Python are only for the phone app.

```bash
git clone https://github.com/yaqzan/wayfinder
cd wayfinder
```

On Windows, clone into a folder with a short path, such as `C:\dev`. The phone app's tools can fail in deeply nested
folders.

**Check:** `git ls-files .claude` lists six files: four in `agents/` and two in `commands/`.

## 2. Write LOCAL.md

```bash
cp LOCAL.example.md LOCAL.md
```

Every session reads this file and takes each line as true on every trip. **Ask user** for these, and write the answers
in place of the comments:

- **Diet.** Allergies and restrictions of everyone who usually travels with them. Always fill this in, even if it's
  "None". Every trip takes this line as true and doesn't ask again.
- **Home base.** Where trips usually start. Delete the line if they'd rather not say.
- **Live-app domain.** Only if they want the phone app and have a domain on Cloudflare. Otherwise delete the line.

**Check:** `git status --short` prints nothing, so `LOCAL.md` is ignored, and the file has no `<!--` left in it.

## 3. Start the first trip

**Ask user** to do this part, since it needs a new session in this folder and their answers:

1. Open a terminal in the `wayfinder` folder and run `claude --model opus`. Say yes if it asks whether they trust the
   folder.
2. Type `/new-trip` and a short name with dashes, such as `/new-trip lofoten-march`.
3. Answer the questions. Say what they hope the trip feels like as well as what they want to see, because places are
   scored against that.

The research starts by itself after the questions and takes a while. Claude Code asks before it searches the web or
writes files, unless the user allows that for the session. Tell them that one trip is a big job for their Claude plan,
and that a short trip in a small area is a good first one.

**Check:** before the user starts, typing `/` in that session lists `new-trip` and `research`. When it's done,
`trips/<name>/` holds `BRIEF.md`, `ITINERARY.md` and `REJECTED.md`.

## 4. Optional: the phone app

This shows the example trip on this computer. It needs no account and puts nothing online.

| need | check | if it's missing |
|---|---|---|
| Node 22 or newer | `node --version` | https://nodejs.org |
| Python 3.11 | `python --version`, or `py -3.11 --version` on Windows | https://www.python.org/downloads/ |

On Windows, Python also needs the list of time zones. Use `py -3.11` here, because the sessions that build the app do:

```powershell
py -3.11 -m pip install tzdata
```

Then, with `py -3.11` in place of `python` on Windows:

```bash
npm --prefix templates/live/worker ci
python templates/live/validate.py trips/example-lofoten/plan.json
python -u templates/live/deploy.py example-lofoten --dev
```

**Check:** the second command prints three days and ends with `0 error(s), 3 warning(s)`. The last one keeps running,
prints a link like `http://127.0.0.1:8787/?k=...`, and then `Ready on http://127.0.0.1:8787`. That link opens the example
trip. The same address without `?k=...` says `not found`, which is the lock working.

Stop it with Ctrl+C. Port 8787 taken? Add `--port <n>`.

If `npm` can't find a file or `wrangler` fails to start, move the clone to a shorter path and run these again.

### Putting a trip online

`/research` decides whether a trip needs the app, does the work, and says what it will create in Cloudflare before it
does. If the user never wants it, they can say so in the interview. Two things have to be done first, once. **Ask user**
to:

1. Make a free Cloudflare account, and sign in with `npx wrangler login`, run from `templates/live/worker`.
2. Give their account id, which `npx wrangler whoami` prints in the same folder. Set it as the environment variable
   `CLOUDFLARE_ACCOUNT_ID` before starting Claude Code. Signing in isn't enough by itself.

Run the trip with `--dev` once before its first real deploy, which needs the `wrangler.toml` that `--dev` writes.

Anyone who has the trip's link can open it, tick things off and change times, so share it only with people on the trip.
The steps Claude follows are at the end of [`templates/live/SCHEMA.md`](templates/live/SCHEMA.md).

**Check:** the link opens on the phone. Without its `?k=...` part it says `not found`. If the plan sets `trip.public` to
`true`, anyone with the address sees a page with only the forecast.

## Updating

```bash
git pull
```

Your trips, `LOCAL.md` and `DECISIONS.md` are left alone. If you use the phone app, run
`npm --prefix templates/live/worker ci` again.

**Check:** `git status --short` prints nothing.

## Removing it

1. If a trip went online, delete its Worker `wf-<trip>` and its KV namespace `wf-<trip>-kv` in the Cloudflare dashboard.
2. Delete the folder. **Ask user** first: `trips/`, `LOCAL.md` and `DECISIONS.md` are in it, and there is no other copy.
