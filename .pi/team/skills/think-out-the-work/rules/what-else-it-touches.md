# See what else goes through it

You test the case of the ticket and it works. The same function also serves another screen, another key, another program, and nobody asked you to look there. The test of your case can not tell you.

Before the change, list what goes through the place you change:

- every caller and reader: `rg` the name, and read them, do not only count them;
- every way into the same path: keyboard, mouse, a program, the settings file;
- the states a terminal can be in: the other screen (vim, less), scrolled back, searching, a selection, a resize, a window that is not active;
- the threads and the lock in `ARCHITECTURE.md`;
- what is written down about it: `config.toml`, `docs/`, `ARCHITECTURE.md`.

For each one: does it stay right, and how do you know. What has to stay as it was and has no test, gets one.

## Wrong

> Ticket: typing scrolls to the bottom. Done in the function that writes to the PTY. The test with a key passes.

## Right

> `rg` shows three writers: keys, paste, and the replies of `vt` to programs. A reply is not typing: with it there, a program that asks for the cursor position would make you jump.
> Done for keys and paste. A test holds that a reply does not scroll.

## Check yourself

- [ ] Did you read every caller of what you changed?
- [ ] Did you think of the other screen, scrolled back, and a resize?
- [ ] Is what must stay the same held by a test?
- [ ] Are the docs and `ARCHITECTURE.md` still true?
