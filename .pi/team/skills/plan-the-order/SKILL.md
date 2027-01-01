---
name: plan-the-order
description: >
  Decides the order in which tickets are built: which one really waits for
  which, which ones change the same code, and what goes first. Use when
  planning or ordering tickets, when setting or removing waits_for, when
  builders wait or two branches collide, and again after tickets were built
  or added. Not for writing what a ticket asks.
load: auto
short: Planning the order of tickets
keywords: [planner, planning, collision, collide, milestone, volgorde]
paths:
  - ".pi/extensions/tickets/schedule.ts"
---

# Plan the order

Builders work at the same time. A wait that is too much makes one sit for nothing. A wait that is missing lets one build on something that is not there, and a collision that is missed lets two change the same code. The order is good when as much as possible can go on at once, and nothing goes on at once that can not.

How the board and the tools treat an order, and what you can and can not write down: [references/how-the-order-works-here.md](references/how-the-order-works-here.md). Read it before you change a wait.

## The way of working

Read the rule of a step before you do it. Finish a step for all tickets before the next one.

1. **All next to each other:** every ticket that is not done, with its feature, and not only the new ones.
   [rules/all-next-to-each-other.md](rules/all-next-to-each-other.md)
2. **What does each ticket make, and what does it need?** Looked up in the code, not in the titles.
   [rules/makes-and-needs.md](rules/makes-and-needs.md)
3. **Write down real waits:** B waits for A when B uses what A makes.
   [rules/real-waits.md](rules/real-waits.md)
4. **Find collisions:** two tickets that change the same code go after each other, also when they are about something else.
   [rules/collisions.md](rules/collisions.md)
5. **Take away waits that are not needed.**
   [rules/waits-not-needed.md](rules/waits-not-needed.md)
6. **Choose the order:** real bugs, then what brings the next milestone closer, then the rest.
   [rules/choose-the-order.md](rules/choose-the-order.md)
7. **Give each new ticket its place:** under a feature that exists, under a new one, or alone.
   [rules/a-place-for-each.md](rules/a-place-for-each.md)
8. **Check:** can something start right away, is there no circle?
   [rules/check-the-whole.md](rules/check-the-whole.md)

A real wait (step 3) and a collision (step 4) are written down with `waits_for`. The order of step 6 is not a wait, it is the place on the board. A ticket that is not worked out yet can not hold a wait: put that one in your list.

When a ticket in Refined or Approved waits for one in Ideas or Backlog, put that one in Next with `ticket_next`. When something is needed that has no ticket at all, give the ticket that needs it back to the refiner with `ticket_back`, and say what is missing.

At the end, tell the user in a list: the waits you added and took away, each with why, the order, for each new ticket which place it has and why, what can start right away, and what goes back to the refiner.

## Where you go wrong by yourself

Go through the lists of these rules before you hand over.

| Pitfall | Rule |
|---|---|
| Putting everything after each other to be safe | [waits-not-needed](rules/waits-not-needed.md) |
| Making up a wait because two titles look alike | [makes-and-needs](rules/makes-and-needs.md) |
| Missing a collision, because the subjects have nothing to do with each other | [collisions](rules/collisions.md) |
| Putting tickets together because they have the same subject | [a-place-for-each](rules/a-place-for-each.md) |
| Changing what a ticket asks, and not giving it back to the refiner | [give-it-back](rules/give-it-back.md) |
| Deciding the order once, while things are built in the meantime | [decide-again](rules/decide-again.md) |
