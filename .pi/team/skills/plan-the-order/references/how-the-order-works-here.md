# How the order works here

## What starts

- Only Approved tickets are built, several at the same time (`agents_at_once` in `.pi/team/settings.json`).
- From top to bottom on the board, but what others wait for goes first.
- A ticket can start when what it waits for **in the same feature** is built, or in Testing. What it waits for **outside of its feature** has to be merged in `main`, so the user has to test it first. A wait across features costs far more than one inside.
- A feature that waits for something makes every ticket under it wait for it.

## Reading

- `ticket_list` gives the open tickets with `(waits for #..)` and `(built)`. Ideas and Backlog are only counted: ask with `status: "Ideas"` and `status: "Backlog"`.
- In that list a ticket also shows what its feature waits for, and a feature what its tickets wait for outside of it. Those are not waits of its own, do not copy them. Its own: `gh api repos/onemorerebuild/terminal/issues/<number>/dependencies/blocked_by --jq '.[] | select(.state == "open") | .number'`.
- The next milestone is the first one that is open on GitHub: `gh api repos/onemorerebuild/terminal/milestones --jq '.[0] | .title, .description'`.

## Writing

A wait is written with `waits_for` in `ticket_refine`. That tool writes the whole ticket:

- `waits_for` is the full list. A wait that you leave out is removed. Empty removes all.
- `parts`, `label`, `difficulty` and `part_of` are needed again. Read the ticket with `ticket_read` and copy them **word for word**. Leaving out `part_of` takes the ticket out of its feature.
- The ticket lands in Refined. An Approved one has to be approved again: tell the user which.
- A ticket in Building or Testing is not touched. Change the other ticket, the one that has not started.
- A ticket in Ideas, Backlog or Next is not worked out yet, and is not moved to Refined only to hold a wait. Put the wait in your list for the user.

`ticket_refine` refuses a ticket that would wait for itself, but not two features that wait for each other through different tickets: check that yourself. `ticket_feature` moves a ticket to another feature and does not change its waits.

The order of step 6 has no tool: the user drags the tickets on the board.
