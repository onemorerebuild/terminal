# Find out what nobody knows, before the ticket is ready

"Find out whether it is possible, and build it" gives the builder a ticket with an unknown result: the work may be an hour or a week, and the choice that follows from the answer is made without the user. So what has to be found out becomes **one question with an end**: it has an answer you can write down, and you know when you have it.

Hand it to a researcher on Haiku with `research`, and several questions to several researchers at the same time. When you do not have that tool, run it yourself:

```sh
pi --plain -p --model anthropic/claude-haiku-5-5 "Read the code in crates/vt. Does it tell the window when the title changes? Answer yes or no, with the file and line."
```

Put the answer in the ticket, with how it was found out. Check an answer that the whole ticket hangs on. What the user has to decide is not research: that is a question to them.

## Wrong

> Do: Investigate how fonts are loaded and improve emoji support.

No end, and no result.

## Right

The question: "Does the font library we use draw a colour emoji, yes or no?" The answer comes back, and the ticket says:

> Do: A colour emoji shows in colour. Found in the code: the library draws it, the window gives it the text colour.

(An example of the form, not a fact about this code.)

## Check yourself

- [ ] Is every unknown that changes the result answered in the ticket?
- [ ] Was each question one question, with an answer you could write down?
- [ ] Does the ticket say how it was found out: measured, or only read in the code?
