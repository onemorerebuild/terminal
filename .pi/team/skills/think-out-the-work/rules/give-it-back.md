# What the ticket leaves open goes back

A ticket should be clear. When it is not, the easy way is to pick what seems sensible and build it. The user then gets their program with a choice in it that they did not make, often without knowing there was one. And the next ticket is just as unclear, because nobody heard of it.

**Open** is what the user would see or feel and the ticket, `ARCHITECTURE.md`, the code and the settings do not decide: a key, a default, what happens to what is there now, which of two meanings of a sentence. Making it a setting does not close it: the name and the default are still the choice.

**Not open** is how the code does it: names, structure, which function. That is yours. So is what one look in the code answers.

Look for this before you build. When it is open:

1. Do not build it, also not the clear part, and do not commit. A commit is reviewed and delivered as if the ticket was done.
2. Ask it with `ticket_question`, as a mistake in the ticket: what is open, and the choices. It holds 280 characters. Without that tool, say the same in your answer.
3. Stop. You get the ticket back with the answer in it, under "Answer of the user".

The words "Mistake in the ticket" are how the one who writes tickets finds it and gets better.

## Wrong

> Ticket: a shortcut opens a new window.
>
> The ticket names no key and no folder. Built with `ctrl-shift-n`, in the home folder, both as settings. Mentioned in the commit.

## Right

> `ticket_question`: "Mistake in the ticket: two choices are open. 1. Which key opens a new window (`ctrl-shift-n`?). 2. Does it start in the folder of this shell, or in home? Nothing is built."

## Check yourself

- [ ] Did you look in the code, the settings and the docs whether it is decided already?
- [ ] Is it something the user sees, and not only how you write it?
- [ ] Does the question say what is open, so that it can be answered in one line?
- [ ] Does it start with "Mistake in the ticket", and is nothing committed?
