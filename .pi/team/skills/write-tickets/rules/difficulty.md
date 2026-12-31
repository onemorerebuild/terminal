# Difficulty is what the builder has to figure out

Every ticket that is built gets a difficulty, and it chooses which model builds and reviews it. A feature is not built itself, the one you give it does nothing.

| Difficulty | For |
|---|---|
| **Simple** | Searching, measuring, general work. Nobody reviews it |
| **Light** | Text, a small bug |
| **Normal** | A new setting |
| **Heavy** | More parts at once, such as splits |

A long text is often a light ticket, because everything is spelled out, and one line such as "no flicker while resizing" can be the heaviest. Judge by what is left to figure out and what can go wrong: how many crates it touches, whether threads, timing or the lock in `ARCHITECTURE.md` are involved, whether there is an example in the code to follow, and whether it can be tested without the real screen.

`ticket_refine` asks for it, so it does not go in the text.

## Wrong

> Heavy, because the ticket has eleven lines of Expected: all of them are one colour in `config.toml`.

## Right

> Normal: eleven colours, each follows a setting that exists.

and for a ticket of one line:

> Heavy: it depends on the timing between the reader and the drawing, and only the real screen shows it.

## Check yourself

- [ ] Did you judge the work, not the length of the ticket?
- [ ] Can you say in one sentence what makes it light or heavy?
- [ ] Is it Simple only when nothing breaks without a review?
