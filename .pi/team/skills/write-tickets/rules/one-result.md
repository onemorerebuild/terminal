# One result for each ticket

The test is one sentence: "After this ticket, ...". It has to be a result somebody can see, without "and also".

**Split** when there are two results that are useful without each other, or when one part has an open question and the other can be built now.

**Do not split** when the parts only do something together: a setting, the code that reads it and its documentation are one ticket. A piece that is too small to be tried on its own goes with the piece it serves.

A ticket does one thing and has at most 300 words, the tool refuses more. A ticket that is refined again gets no more work in it: what is new becomes its own ticket (`ticket_new`). A feature with tickets under it can be longer, the plan is there.

There are no estimates or sprints here. Size is only about the result. Several results that together make one larger thing are a feature with tickets under it.

## Wrong

Too big:

> Do: The terminal has tabs, splits and saved sessions.

Too small, three tickets: "Add the setting `cursor.trail`", "Read the setting", "Draw the trail".

## Right

A feature "Several shells in one window", with tickets under it: "A key opens a second shell in a tab", later "A window can be split in two".

One ticket: "A moving cursor leaves a short trail, and `cursor.trail = false` turns it off."

## Check yourself

- [ ] Does the result fit in one sentence without "and also"?
- [ ] Can the user see or try the result of this ticket alone?
