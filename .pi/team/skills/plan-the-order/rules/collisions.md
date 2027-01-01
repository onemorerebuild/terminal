# Find collisions

Two builders work in their own branch. When both change the same code, the second one collides, goes back to its builder, and is reviewed and tested again. The subjects do not warn you: #117 (templates for tickets and pull requests) and #120 (the columns Backlog, Next and Refined) sound apart, and both changed `index.ts`, `rules.ts`, `github.ts`, `rules.test.ts` and `WORKFLOW.md`.

So compare the "Changes" of step 2 for every pair that can run at the same time. The text of a ticket has them under "Changes", as the refiner expects them. A feature changes what the tickets under it change. The same code is the same function, type, list or paragraph, or lines close by. Then one waits for the other: the one that changes the base, or the smaller one, goes first.

A file that both only add to at another place (a new setting in `config.toml`, a new test) is not a collision.

## Wrong

> #931 "Blinking cursor speed" and #932 "Copy with a right click": nothing to do with each other, both start.

Both add a field to the same `Session` setup and change the same mouse and draw code in `crates/window/src/lib.rs`.

## Right

> #931 and #932 both change the view in `crates/window/src/lib.rs`: the same struct and `new`. #932 is bigger, so `waits_for: [931]` on #932. In your list: "collision, not a use".

## Check yourself

- [ ] Did you compare the files and functions of every pair, also of different features and subjects?
- [ ] Did you compare with what is in Building, Checking, Review and Stopped too?
- [ ] Is every collision in `waits_for`, on the ticket that has not started, or in your list when that one is not worked out yet?
