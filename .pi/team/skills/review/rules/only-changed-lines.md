# Look past the changed lines

The diff shows what was typed, not what it touches. A function that now returns something else is right in the diff and wrong at the caller that is not in it. And what should have changed and did not is never in a diff.

For everything that changed its meaning, its arguments, its return or its order:

- `rg` the name, and read every caller and reader;
- every way into the same path: keyboard, mouse, a program, the settings file, another window of pi;
- what says how it works: `config.toml`, `docs/`, `ARCHITECTURE.md`, the profiles, `WORKFLOW.md`;
- the same mistake elsewhere: when it was solved in one place, search for the others.

## Wrong

> The diff makes `width` count cells and not pixels. The three changed lines are right.

A fourth place, not in the diff, still divides it by the width of a cell.

## Right

> `rg width` shows five readers, the builder changed four. Resizing the window gives a terminal of 9 columns: the fifth one, in the file of `window`.

## Check yourself

- [ ] Did you search for every changed name, and open the files that are not in the diff?
- [ ] Which line of the ticket has no changed line at all? Is it really done already?
- [ ] Are the docs still true?
