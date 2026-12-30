# Proof comes first

The reader cannot see what you saw. Without the proof next to it, a sentence you checked looks the same as one you made up, and both get built on. A list of links at the end does not help: nobody knows which link holds which sentence, and often one holds none.

The proof is one of two:

- the command, with what came out;
- the link, or the file and line, with the sentence or line it is about, copied.

A sentence with neither goes out, or starts with "Guess:".

## Wrong

> The setting is read at start-up, so a change needs a restart. It is safe to change.
>
> Sources: the README, the code.

## Right

> The setting is read once, at start-up: `rg -n "load_settings" src/` gives one call, `src/main.rs:12`, in `fn main`.
> Guess: so a change needs a restart. Not tried.

"It is safe to change" had no proof and is gone.

## Check yourself

- [ ] Has every sentence of the answer its proof right next to it, or the word "Guess"?
- [ ] Is what came out, or the quoted line, copied and not retold?
- [ ] Does the proof say what the sentence says, and not something close to it?
- [ ] Did you open every link yourself? A search result's summary is not the page.
