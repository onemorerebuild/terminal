# Look at what is there before you add something

You search for the word the ticket uses, find nothing, and write it new. The thing was there under another name: the ticket speaks of what the user sees, the code of how it is done. Now there are two ways to do one thing, two settings that go against each other, and a bug fixed in one stays in the other.

Search by what it does:

- the settings and their comments, in `config.toml`. Each is something the program can already do;
- the words a programmer would use, and the words of the library or the protocol (the escape sequence, the event);
- the nearest thing that already works. Follow it from where it comes in to what the user sees;
- the docs, and the tests: their names say what the code does;
- what the dependency already does, before you do it yourself.

When most of it exists, use it and add only what is missing. When all of it exists, the right result may be no new code: say that, with where it is and how to use it. Do not build a second one to have something to show. When what exists does it in another way than the ticket describes, and the difference is something the user sees, that is a [choice for the user](give-it-back.md).

## Wrong

> Ticket: the user can mark a word with two clicks, and it goes where the middle button pastes it.
>
> `rg double_click` finds nothing. A click counter and a new clipboard path are added in the window.

## Right

> `rg -i "click|word|primary" config.toml crates/` finds `selection.word_separators`, `paste.middle_click` and `write_to_primary`. Two clicks already select a word, and letting go of the button already puts it where the middle button takes it.
> Nothing to build. Said so, with the lines that do it and how to try it.

## Check yourself

- [ ] Did you search for what it does, with more than the words of the ticket?
- [ ] Did you read the settings that are near it?
- [ ] Did you follow the nearest thing that works, to the end?
- [ ] Does your report say what you found and used, with file and line, also when it changes what the ticket expected?
