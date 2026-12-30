# What does each ticket make, and what does it need?

A title names a subject, not code. Two titles with the same word can have nothing to do with each other, and a wait you make up from them holds a builder for nothing. So read the text of every ticket, then the code it will touch, and write down three things: what it makes, what it needs, and which files and functions it changes.

"Needs" is something that is not there yet. For what is in the code already, nobody has to wait.

## Wrong

> #911 "Colors for the search matches" and #912 "Search in the scrollback": both search, so #911 waits for #912.

The search and its colors `match` and `match_current` are in `config.toml` already. #911 needs nothing from #912.

## Right

> | Ticket | Makes | Needs | Changes |
> |---|---|---|---|
> | #911 | an underline under matches | the search (exists) | drawing in `window`, `settings` |
> | #912 | search with a regular expression | the search (exists) | the search in `vt` |
>
> No wait, no shared code.

## Check yourself

- [ ] Did you open the code for every ticket, not only read its title?
- [ ] Is every "needs" either in the code now, or made by a ticket you can name?
- [ ] Did you write down the files each one changes, also `config.toml`, the settings and `WORKFLOW.md`?
- [ ] Is there no wait that rests only on words that look alike?
