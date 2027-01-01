# Read it as a builder who knows nothing else

You know the whole pile, so you read your ticket with everything in your head. The builder has only the ticket and the code. "It", "like before", "the other window" and "as discussed" mean nothing to him. Read each ticket again as that builder: **one place where he has to guess, and it is not ready.** A good way to test it is to give only the text of the ticket to a fresh agent and ask what has to be built and what it would have to ask.

Two lines that go against each other are such a place too. "Shows at every change of the size" in "Do" and "a new window shows nothing" in "Expected" leave open what happens when the desktop resizes a window as it opens. Lay every line of "Expected" next to "Do", and again after an answer of the user changed the text.

A question that only the user can answer goes to Refined with the ticket, because that is where the user reads it. The ticket is then not ready to build, and you say so.

## Wrong

> Do: Do the same for the other one as we did for the bell.

## Right

> Do: A notification of a program also flashes the window when the window is not active, in the same way as the bell does (#41, `notifications.flash`).

(`#41` stands for the real number.)

## Check yourself

- [ ] Someone who knows nothing about it can pick it up.
- [ ] The result is one sentence, and it says the result, not the steps.
- [ ] Every line of Expected is yes or no, and can be tested.
- [ ] No line of Expected goes against "Do" or against another line.
- [ ] Every part in "Changes" says what else uses it, looked up, or that nothing else does. What has to keep working there is in "Expected".
- [ ] A bug has steps, what happens and what should happen.
- [ ] What had to be found out is answered in the text. The only open questions are marked ones for the user, and you told the user about them.
- [ ] The words of the user are in it, and none of your choices pose as theirs.
- [ ] It is linked: `part_of`, `waits_for`, and no double.
- [ ] New settings are named with their defaults, and every None is meant.
- [ ] It has a difficulty.
