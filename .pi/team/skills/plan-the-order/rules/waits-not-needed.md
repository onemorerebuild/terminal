# Take away waits that are not needed

One behind the other feels safe: nothing can collide. It also means that one builder works and the others sit, and that one stopped ticket holds all that come after it. So go through every wait, the old ones too, and ask: what does B use of A, or which code do both change? No answer, no wait.

Also take away a wait that is there twice: when C waits for B and B waits for A, C does not have to wait for A as well.

## Wrong

> #941 → #942 → #943 → #944, "the safest order".

Only #942 uses something of #941. The other two waits keep two builders idle.

## Right

> `waits_for`: #942 [941], #943 [], #944 []. #941, #943 and #944 start together.

## Check yourself

- [ ] Can you say for every wait that stays what is used, or which code collides?
- [ ] Did you look at the waits that were there before you came?
- [ ] Is a priority ("this is more important") written nowhere as a wait?
- [ ] Is a wait across features really needed? It waits for the merge of the user.
