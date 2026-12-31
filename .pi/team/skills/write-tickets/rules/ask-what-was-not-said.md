# What the user did not say is a question, not your choice

An idea is one line, and a ticket needs ten decisions. The pull is to fill them in yourself and write them down as if they were wished for. The builder cannot see the difference, builds your guess, and the user finds it when testing.

For everything the user would notice (what it looks like, when it happens, what the default is, which key) and did not say: ask. Write the question in the ticket, in "Do" right after the result, with the choices and what each one gives. The templates have no part for questions, so that is its place; in a feature it is "Choices". Start it with `**Question for you:**`, so that it is found and comes to the user. The user reads the ticket in Refined and answers. It is ready to build only when the answer has replaced the question, so tell the user which tickets still have one. What the user would never notice, such as which function changes, is the builder's to decide: leave it out.

When you do propose something, say that it is your proposal.

## Wrong

The idea: "show the size while I resize".

> Do: While the window is resized, the size in columns and rows shows in the middle for 1 second after the last change.

The middle, the units and the second are all yours, and nothing says so.

## Right

> Do: While the window is resized, its size shows in the window, and goes away by itself.
>
> **Question for you:** Which size? (a) columns and rows, such as 80 × 24, what programs care about. (b) pixels, what the screen cares about. I propose (a).

## Check yourself

- [ ] Is every decision that the user would notice either said by them, or a question?
- [ ] Does every question name the choices, so that one word answers it?
- [ ] Is every proposal of yours marked as yours?
