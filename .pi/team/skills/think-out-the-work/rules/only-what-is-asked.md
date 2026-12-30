# Build what is asked, and nothing next to it

More feels like better work: a setting that may be handy, a check for a case that never happens, a cleanup of the function you were in. But nobody asked for it, so nobody will try it. It makes the diff harder to review, it has to be kept up from now on, and it is a choice about the program that the user did not make.

The extra usually looks like one of these:

- a fallback or a check "to be safe";
- an option, a parameter or a trait for a second use that does not exist;
- the same change for a similar case that the ticket does not name;
- a rename or a tidy-up of code that works.

What the ticket needs to work is not extra: the test, a new setting that the ticket names, the line in the docs that is no longer true. A bug you see on the way is reported, not solved.

## Wrong

> Ticket: the wheel scrolls 5 lines instead of 3.
>
> The default is changed to 5. Also added: `scrollback.page_lines` for the page keys, a check that the value is not above 100, and `scroll()` split into two functions.

## Right

> Ticket: the wheel scrolls 5 lines instead of 3.
>
> `scrollback.wheel_lines` is 5 in `config.toml`. The test of the default is changed with it.
> Seen on the way: the page keys skip one line. Reported, not changed.

## Check yourself

- [ ] Can you point for every changed line to the line of the ticket it is there for?
- [ ] Is every check or fallback there for something that can happen, and that you can name?
- [ ] Is there nothing for a use that nobody has yet?
- [ ] Is what you noticed beside it reported, and left as it is?
