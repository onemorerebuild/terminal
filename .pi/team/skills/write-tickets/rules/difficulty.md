# Difficulty is what the builder has to figure out

Every ticket that is built gets a difficulty: **easy**, **normal** or **hard**. A feature is not built itself and gets none. A long text is often an easy ticket, because everything is spelled out, and one line such as "no flicker while resizing" can be the hardest. Judge by what is left to figure out: how many crates it touches, whether threads, timing or the lock in `ARCHITECTURE.md` are involved, whether there is an example in the code to follow, and whether it can be tested without the real screen.

The templates have no part for it: write it as the last line of "Do", with the reason.

## Wrong

> Difficulty: hard. (Because the ticket has eleven lines of Expected: all of them are one colour in `config.toml`.)

## Right

> Difficulty: easy. Eleven colours, each follows a setting that exists.

and on a ticket of one line:

> Difficulty: hard. It depends on the timing between the reader and the drawing, and only the real screen shows it.

## Check yourself

- [ ] Did you judge the work, not the length of the ticket?
- [ ] Does the reason say what makes it easy or hard?
