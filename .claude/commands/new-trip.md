---
description: Create a new trip folder and interview the architect's user to fill in the BRIEF.
argument-hint: <trip-name>
---

Create a new trip named `$ARGUMENTS` and fill in its brief by interview, then **continue straight
into the research** unless the brief is too thin to research well (see step 5).

## Steps

1. **Validate the name.** `$ARGUMENTS` is the trip name (kebab-case, e.g. `lofoten-march`). If it
   is empty, ask for one and stop. If `trips\$ARGUMENTS\` already exists, say so and ask whether to
   continue editing the existing brief or pick a new name — do not overwrite.

2. **Scaffold.** Create `trips\$ARGUMENTS\` and `trips\$ARGUMENTS\findings\`. Copy
   `templates\BRIEF-template.md` to `trips\$ARGUMENTS\BRIEF.md`.

3. **Interview.** Work through the brief conversationally — not as a form dump. Ask in small
   batches, follow up on vague answers, and offer concrete examples when the user hesitates. Cover:

   - **Destination and region focus** — country, and how tightly focused (one valley, or a
     500 km arc?)
   - **Dates** — arrival and departure, and how fixed they are
   - **Party** — how many people, ages, fitness, languages, anything that constrains
   - **Vehicle** — hire car and drivetrain, own vehicle, public transport, none
   - **Pace** — hours of driving tolerable per day, and whether they prefer few deep days or many
     shallow ones
   - **Budget** — overall shape, and where they will and won't spend
   - **Lodging style** — hotel, cabin, guesthouse, camping, mixed; booked or flexible
   - **Food curiosity** — what they want to eat that they could only eat here. **Diet comes from
     `LOCAL.md`**: if it has a filled-in Diet line, take it as true and don't ask. If the file or
     the line is missing, ask once about allergies and restrictions, and offer to save the answer
     there. Either way, ask about a *guest's* restrictions where a specific shared meal is planned.
   - **Goals** — the heart of it. Push for both:
     - **anchor events** — fixed points: a specific place on a specific evening, a booked ticket,
       a festival date
     - **experience goals** — qualitative and soft: "experience how the place actually lives",
       "see the working coastline, not the photographed one". Ask for these explicitly; users
       under-report them because they sound unactionable. They are the most important input to the
       rubric's goal-fit axis.
   - **Must-includes** — non-negotiables, whatever the research says
   - **Hard exclusions** — what they will not do: no boats, no crowds, no hikes over 3 hours, no
     places that require booking three months out
   - **Risk tolerance for speculative picks** — will they drive an hour on a single unverified
     local mention, or do they want everything triangulated? This sets whether the triangulation
     rule's exception applies at all.

4. **Write.** Fill in `trips\$ARGUMENTS\BRIEF.md` completely, marking anything the user left open
   as `TBD` rather than inventing it. Show the completed brief back, calling out the judgment calls
   you made and the `TBD`s that remain, and apply any corrections.

5. **Continue into research — don't hand the user a command to type.** Sort the remaining `TBD`s
   into two piles and act on the answer:

   - **Blocking:** the research would be *wrong*, not merely narrower, without it. Region, dates,
     party, the driving ceiling, or an anchor with a fixed date. Ask, and wait.
   - **Non-blocking:** anything a gatherer can investigate, anything that only *narrows* a candidate
     set later, and anything you can proceed on under a clearly stated assumption. Vehicle choice is
     a question **for the logistics agent**, not a prerequisite. State the assumption in the brief,
     scope the gatherers wide enough that a later answer narrows rather than invalidates, and go.

   If nothing is blocking, **run the `/research $ARGUMENTS` workflow yourself, in the same turn.**
   Say you're doing it and name the assumptions you're proceeding on. If something *is* blocking,
   ask that specific question — not a generic "shall I proceed?".

   The user invoking `/new-trip` is asking for a researched trip. A brief is an intermediate
   artifact, not a deliverable. **Never end a turn by telling the user to type the next command,
   or by handing them a script to run, when you can do the work yourself.** This applies to every
   command in this repo, not just this one.
