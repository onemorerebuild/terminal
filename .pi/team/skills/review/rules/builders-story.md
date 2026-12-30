# Do not start from the story of the builder

The builder tells what it meant to build, and it believes that it did. Read that first and you check the story against the code: does it do what the message says? What the story left out, you do not miss either. You review with fresh eyes only until you have read it.

The order is: the ticket, then what can go wrong, then the code, and the report last. The message of a commit is part of the report: list commits with `git log --format=%h`, and read the messages at the end.

## Wrong

> The commit says: "A closed tab gives its place to the one on the left. Tested." The code moves the focus to the left. Good.

The ticket also said what happens when the first tab is closed. The message did not, so nobody looked.

## Right

> From the ticket: close in the middle, close the first, close the last one left, close one that is not active.
> Then the diff. Closing the first tab takes index `0 - 1`.

## Check yourself

- [ ] Did you write down what can go wrong before you opened the diff?
- [ ] Does every line of "Do" and "Expected" have something you checked?
- [ ] For each claim of the builder, "tested", "not possible", "already so": did you see it yourself?
