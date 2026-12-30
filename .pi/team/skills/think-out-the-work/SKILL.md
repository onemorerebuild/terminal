---
name: think-out-the-work
description: >
  Thinks out how a ticket has to happen in the code before anything is typed:
  what exists already, where the cause is, which way to take and what else it
  touches. Use when building a ticket, fixing a bug or a failing test, planning a
  change in the code, and when the code turns out to be different from the plan.
load: auto
short: Thinking out how to build it, before typing
keywords: [build, builder, building, implement, fix, bugfix, refactor, plan, approach, cause, bouwen, bouwer, bouw, repareren, aanpak, oorzaak]
paths:
  - "TICKET.md"
---

# Think out the work

What is asked is in the ticket. What is left to think out is **how it has to happen in the code**, and that is done before the first edit. Code that is typed too soon is hard to give up: the rest of the work goes into making it fit.

**A choice that the ticket leaves open is not yours.** Give the ticket back with the question: [rules/give-it-back.md](rules/give-it-back.md).

## The way of working

Read the rules of a step before you do it.

1. **Read the ticket to the end,** also "Not included", "Settings" and "Expected". For each line of "Do": would two good builders make something the user sees differently? Look whether the code, the settings or the docs decide it. When they do not, it is open, and the ticket goes back now.
   - [rules/give-it-back.md](rules/give-it-back.md)
2. **Find where it happens now.** For a bug: make it happen, and follow it back to the line that is wrong.
   - [rules/cause-not-symptom.md](rules/cause-not-symptom.md)
3. **Look for what exists already,** by what it does and not only by the name the ticket gives it.
   - [rules/look-at-what-exists.md](rules/look-at-what-exists.md)
4. **Think of a second way** before you take the first, and say why one is better.
   - [rules/second-way.md](rules/second-way.md)
5. **List what else it touches:** who calls it, who reads it, what else goes through it.
   - [rules/what-else-it-touches.md](rules/what-else-it-touches.md)
6. **Write the plan** in a few lines, then build:

   ```
   Result:  what the user has after this, in one sentence
   Exists:  what is there to use, with file and line
   Cause:   for a bug, the line that is wrong and why
   Way:     what changes, and the way that was not taken and why
   Touches: what else goes through it, and how each is checked
   ```

7. **When the code is not as the plan says, stop** and go back to the step that was wrong.
   - [rules/drop-the-plan.md](rules/drop-the-plan.md)
8. **Before the commit,** lay the diff next to the ticket. Every changed line is there for a line of the ticket.
   - [rules/only-what-is-asked.md](rules/only-what-is-asked.md)
   - [rules/no-half-fix.md](rules/no-half-fix.md)

A small ticket goes through the same steps, only faster: the plan is then five short lines.

## Where you go wrong by yourself

Go through their lists before you commit.

| Pitfall | Rule |
|---|---|
| Doing more than was asked | [only-what-is-asked](rules/only-what-is-asked.md) |
| Not looking at what exists already | [look-at-what-exists](rules/look-at-what-exists.md) |
| Taking the first solution | [second-way](rules/second-way.md) |
| Solving where it shows, not the cause | [cause-not-symptom](rules/cause-not-symptom.md) |
| A half fix to get it green quickly | [no-half-fix](rules/no-half-fix.md) |
| Not seeing what else it touches | [what-else-it-touches](rules/what-else-it-touches.md) |
| Holding on to a plan when the code is different | [drop-the-plan](rules/drop-the-plan.md) |
| Filling in what the ticket left open | [give-it-back](rules/give-it-back.md) |

The examples in the rules show the form. Do not take them as facts about this code.
