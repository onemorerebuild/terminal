# Do not stop at the first answer

The first page that answers feels like the end of the search. It is the one that matched your words best, not the one that is right. It may be old, about another version, or simply wrong, and nothing on it tells you.

The first answer is a claim to check. Check it against something that did not get it from the same place: a measurement, or the source.

## Wrong

> Question: how many lines of history does the program keep by default?
> Found in `docs/faq.md`: "It keeps 1000 lines." Answer: 1000.

## Right

> `docs/faq.md` says "It keeps 1000 lines."
> The source says otherwise: `src/config.rs:40` has `history: 5000`, and `git log -S"history: 5000"` shows it changed after the FAQ was written.
> Answer: 5000. The FAQ is out of date.

## Check yourself

- [ ] Is there a second proof that does not come from the first?
- [ ] Did you check how old the first one is, and which version it is about?
- [ ] Did you look further than the first file or page that matched?
