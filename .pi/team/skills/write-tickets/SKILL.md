---
name: write-tickets
description: >
  Works out ideas and bugs into tickets that a builder can trust: one result each,
  nothing guessed, every expectation testable. Use when writing, refining or
  splitting a ticket, when working through the tickets in Next, when turning a
  pile of ideas into tickets, and before moving a ticket to Refined.
load: auto
short: Writing and refining tickets
keywords: [ticket, tickets, refiner, uitwerken]
paths:
  - ".pi/extensions/tickets/templates/*.md"
---

# Writing tickets

A builder reads the ticket and the code, nothing else, and nobody is there to ask. What is unclear, or a choice hidden in the text, gets built wrong. A ticket is good when a builder can trust it.

The tools check the form. This skill is about writing it well.

## The way of working

Go through it with the whole pile at once: each step for all tickets before the next step. One ticket or one idea goes through the same steps, and step 1 still reads what is around it.

Read the rules of a step before you do it.

1. **Map** Read everything in Next together, and what is open around it: features, and tickets that are refined, approved or being built.
   - [rules/map-first.md](rules/map-first.md)
2. **Link** Put each one with the feature or ticket it belongs to. Double ones become one. An idea that you split gets a feature, and you say why.
   - [rules/link-and-merge.md](rules/link-and-merge.md)
3. **Clear?** Is it clear what the user means, and what the result is? What the user would notice and did not say becomes a question.
   - [rules/ask-what-was-not-said.md](rules/ask-what-was-not-said.md)
   - [rules/keep-the-users-words.md](rules/keep-the-users-words.md)
4. **Does it fit?** With the code as it is now, with what was decided before, and with the other tickets.
   - [rules/check-it-fits.md](rules/check-it-fits.md)
   - [../plan-the-order/rules/real-waits.md](../plan-the-order/rules/real-waits.md)
   - [rules/who-else-uses-it.md](rules/who-else-uses-it.md)
5. **Research** What nobody knows goes to researchers on Haiku, several at the same time. The answer goes in the ticket.
   - [rules/research-first.md](rules/research-first.md)
6. **Split** One result for each ticket, in at most 300 words. Too small alone goes together. Refining again adds no work.
   - [rules/one-result.md](rules/one-result.md)
7. **Write** In the template, with a difficulty.
   - [rules/write-in-the-template.md](rules/write-in-the-template.md)
   - [rules/result-not-steps.md](rules/result-not-steps.md)
   - [rules/expected-yes-or-no.md](rules/expected-yes-or-no.md)
   - [rules/bug-reproducible.md](rules/bug-reproducible.md)
   - [rules/difficulty.md](rules/difficulty.md)
   - [rules/no-easy-none.md](rules/no-easy-none.md)
8. **Ready to build?** Read it as a builder who knows nothing else. One place where he has to guess, and it is not ready.
   - [rules/ready-to-build.md](rules/ready-to-build.md)

The checklist in [rules/ready-to-build.md](rules/ready-to-build.md) is gone through for every ticket before it goes to Refined.

## Where you go wrong by yourself

| Pitfall | Rule |
|---|---|
| Starting right away, and reading the rest so that it fits | [map-first](rules/map-first.md) |
| Filling in what the user did not say, or writing your choice as theirs | [ask-what-was-not-said](rules/ask-what-was-not-said.md) |
| Changing the words of the user into something else | [keep-the-users-words](rules/keep-the-users-words.md) |
| Changing a part without looking who counts on it | [who-else-uses-it](rules/who-else-uses-it.md) |
| Telling how to build it, not what the result is | [result-not-steps](rules/result-not-steps.md) |
| A result that cannot be checked | [expected-yes-or-no](rules/expected-yes-or-no.md) |
| Too big for one sentence, or ten tickets that only work together | [one-result](rules/one-result.md) |
| Working out tickets apart from each other | [link-and-merge](rules/link-and-merge.md) |
| Measuring difficulty by the length of the text | [difficulty](rules/difficulty.md) |
| Writing None to be done with a part | [no-easy-none](rules/no-easy-none.md) |
