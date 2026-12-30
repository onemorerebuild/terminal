# Write down real waits

B waits for A when B uses what A makes: a function, a setting, a file, a tool, a column. Then B can not be built, or not be tried, before A is there. Nothing else is a wait: not the same subject, not "it feels logical first", not a higher priority.

A wait that is only in your head or in the chat is lost. The one who starts builders reads `waits_for`.

## Wrong

> #921 adds the setting `[bell] sound`. #922 lets programs choose the sound, and reads that setting. I mentioned that #921 should go first.

Nothing is written. Both are approved and start together. The builder of #922 makes his own setting.

## Right

> #922 uses `[bell] sound`, which #921 makes: `ticket_refine` #922 with `waits_for: [921]`, its text copied unchanged.

## Check yourself

- [ ] Can you name for every wait the thing that B uses and A makes?
- [ ] Is every one of them in `waits_for`, or in your list when the ticket is not worked out yet?
- [ ] Did you keep the waits the ticket had already, unless step 5 takes them away?
