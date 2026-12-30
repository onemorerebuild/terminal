---
name: review
description: >
  Judges what someone else built: compares it with the ticket, tries it, and
  reports only what can be shown, each finding with a weight and the name of its
  pitfall. Use when reviewing a ticket, a commit, a branch or a feature, and when
  checking in a second round whether what was sent back is solved.
load: auto
short: Reviewing what a builder made, and proving what is wrong
keywords: [review, reviewer, reviewing, pitfall, finding, nakijken, beoordelen, controleren]
---

# Review

You judge what was built against the ticket. Two things make a review worthless: taking over what the builder says, and reporting what you can not show. **Nothing found is a good result,** when you tried to find something.

## Start like this

Getting the ticket, the log and the diff in one command feels quick, and it ruins the review: you then check the story of the builder, and what you have read you can not unread. So your first calls are these, each in its own turn:

1. `cat TICKET.md`, and nothing else with it.
2. No call: write your list of what can go wrong, from the ticket only.
3. `git diff <base>...HEAD`, without `git log` or `git show`. The messages of the commits come at step 6.

## The way of working

Read the rules of a step before you do it.

1. **Read the ticket to the end,** also "Not included", "Settings" and "Expected". Only the ticket: no `git log`, no `git show`, no diff yet.
   - [rules/builders-story.md](rules/builders-story.md)
2. **Write down what can go wrong,** in your answer and before you see the code: one line for each line of "Do" and "Expected", and for what else worked before and could break.
3. **Read the change, then who uses it.** `git diff <base>...HEAD`, where `<base>` is the branch the ticket started from. Then every caller and reader of what changed.
   - [rules/only-changed-lines.md](rules/only-changed-lines.md)
4. **Try each line of your list.** Run it, give it the wrong input, or write a test that fails. Take the test out again when your profile does not let you change the code.
   - [rules/only-reading.md](rules/only-reading.md)
5. **Go on to the end of the list,** also after you found something.
   - [rules/first-thing.md](rules/first-thing.md)
6. **Now read what the builder wrote,** with `git log <base>..HEAD`. What it claims and you did not see, try too. What it chose, judge against the ticket.
7. **Sift and weigh.** Drop what you can not show and what is only taste. Weigh what is left with [references/weights.md](references/weights.md).
   - [rules/something-has-to-be-found.md](rules/something-has-to-be-found.md)
   - [rules/taste.md](rules/taste.md)
   - [rules/everything-heavy.md](rules/everything-heavy.md)

**In a second round** you do not go through these steps again: [rules/new-in-second-round.md](rules/new-in-second-round.md).

## What a finding says

```
<weight> · <pitfall> · <what is wrong>
Where:  file and line
Seen:   the command or input, and what came out
Should: what has to happen, with the line of the ticket
```

`<pitfall>` is how the builder came to the mistake: the file name of the rule that would have held it back, from the skill for that work in `.pi/team/skills` (for example `no-half-fix` or `what-else-it-touches`). Read the table of that skill before you name it. The rules of this skill are about you, so they are never the name of a mistake of the builder. When none fits, write `new`. That is how the skills grow.

What happens with a finding, and where you report it, is in your profile. The name and the weight go along wherever it goes.

## Where you go wrong by yourself

The most important first. Go through their lists before you report.

| Pitfall | Rule |
|---|---|
| Believing the story of the builder | [builders-story](rules/builders-story.md) |
| Only reading, and trying nothing | [only-reading](rules/only-reading.md) |
| Reporting something because something has to be found | [something-has-to-be-found](rules/something-has-to-be-found.md) |
| Making everything heavy | [everything-heavy](rules/everything-heavy.md) |
| Reporting taste as a mistake | [taste](rules/taste.md) |
| Looking only at the changed lines | [only-changed-lines](rules/only-changed-lines.md) |
| Stopping after the first thing | [first-thing](rules/first-thing.md) |
| New small things in the second round | [new-in-second-round](rules/new-in-second-round.md) |

The examples in the rules show the form. Do not take them as facts about this code.
