# Work the pile out as one, not ticket by ticket

Tickets that are written apart from each other overlap, contradict each other, or wait for each other without saying it. Two builders then build the same thing in two ways. So give every ticket a place first: the feature or the ticket it belongs to.

- Double ones become one. The one that stays keeps what both said, in the words used. Close the other with `ticket_close`; when you do not have that tool, tell the user which number can be closed.
- A ticket in Building, Checking, Review or Stopped is not changed any more. When it is the double, the other one stays too, with only what it asks more.
- When a group belongs together and no feature holds it, make the feature yourself (`ticket_new` with type Feature), put the tickets under it with `part_of`, and say in its "Why" why you made it. It goes to Refined with the rest, so the user approves it first. Refine the tickets under it before the feature itself.
- What must be built first goes in `waits_for`, see [check-it-fits](check-it-fits.md).

## Wrong

"Dim the window when it is not active" and "A window in the background is hard to tell apart" each get their own ticket. One says to darken the background, the other to fade the text. Both are approved and both are built.

## Right

One ticket, "Show which window is active". In it: the user wrote "dim the window when it is not active", and in the other ticket "hard to tell apart". You tell the user that the other number can be closed, and why.

## Check yourself

- [ ] Does every ticket have its place: a feature, another ticket, or on its own for a reason?
- [ ] Is there no result that two tickets promise?
- [ ] Did you say why you made a new feature, or which ticket can be closed?
- [ ] Is every real wait between tickets in `waits_for`?
