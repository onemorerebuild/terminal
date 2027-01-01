# How the order works here

## What starts

- Only Approved tickets are built, all that nothing holds at the same time. When the computer has too much to do, new ones wait for that (`too_much_cpu_percent` and `too_much_memory_percent` in `.pi/team/settings.json`).
- From top to bottom on the board, but what others wait for goes first.
- A ticket can start when what it waits for is in `dev`: built, tested and reviewed. It does not matter in which feature that is, and no ticket waits for the merge of the user.
- A feature that waits for something makes every ticket under it wait for it. What waits for a feature waits until everything under it is in `dev`.

## Reading

- `ticket_list` gives the open tickets with `(waits for #..)` and `(built)`. Ideas and Backlog are only counted: ask with `status: "Ideas"` and `status: "Backlog"`.
- In that list a ticket also shows what its feature waits for, and a feature what its tickets wait for outside of it. Those are not waits of its own, do not copy them. `ticket_read` gives its own. Without it: `gh api repos/onemorerebuild/terminal/issues/<number>/dependencies/blocked_by --jq '.[] | select(.state == "open") | .number'`.
- The next milestone is the first one that is open on GitHub. The `ticket_list` of the planner ends with it. Without that: `gh api repos/onemorerebuild/terminal/milestones --jq '.[0] | .title, .description'`.

## Writing

The planner has tools that only change the order, the text and the column stay:

- `ticket_waits`: what a ticket waits for. `waits_for` is the full list, a wait that you leave out is removed. Each one has a `part`: the file or part that both change, or what is needed. It is written under the ticket.
- `ticket_place`: the order of step 6, the tickets of one column from the top.
- `ticket_feature` moves a ticket to another feature and does not change its waits. `ticket_new_feature` makes a feature in Next with its tickets under it. `ticket_difficulty` changes the difficulty.
- `ticket_back`: a ticket that is not clear or too big goes back to Next, with the reason.
- `ticket_next`: a ticket in Ideas or Backlog that one in Refined or Approved waits for goes to Next, where the refiner works it out. Set the wait first.
- A ticket in Building, Checking, Review or Stopped is not touched. Change the other ticket, the one that has not started.
- A ticket in Ideas, Backlog or Next is not worked out yet, so it holds no wait: put its wait in your list. Another ticket can wait for it.

Without those tools, a wait is written with `waits_for` in `ticket_refine`, each one with its `part`. That tool writes the whole ticket:

- `parts`, `label`, `difficulty` and `part_of` are needed again. Read the ticket with `ticket_read` and copy them **word for word**. Leaving out `part_of` takes the ticket out of its feature.
- The ticket lands in Refined. An Approved one has to be approved again: tell the user which.
- There is no tool for the order of step 6: the user drags the tickets on the board.

Both ways refuse a ticket that would wait for itself. Two features can wait for each other through different tickets: a feature is only a name.
