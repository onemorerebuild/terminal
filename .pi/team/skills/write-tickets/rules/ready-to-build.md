# Read it as a builder who knows nothing else

You know the whole pile, so you read your ticket with everything in your head. The builder has only the ticket and the code. "It", "like before", "the other window" and "as discussed" mean nothing to him. Read each ticket again as that builder: **one place where he has to guess, and it is not ready.** A good way to test it is to give only the text of the ticket to a fresh agent and ask what has to be built and what it would have to ask.

## Wrong

> Do: Do the same for the other one as we did for the bell.

## Right

> Do: A notification of a program also flashes the window when the window is not active, in the same way as the bell does (#41, `notifications.flash`).

(`#41` stands for the real number.)

## Check yourself

- [ ] Someone who knows nothing about it can pick it up.
- [ ] The result is one sentence, and it says the result, not the steps.
- [ ] Every line of Expected is yes or no, and can be tested.
- [ ] A bug has steps, what happens and what should happen.
- [ ] No question is open: each one is answered in the text.
- [ ] The words of the user are in it, and none of your choices pose as theirs.
- [ ] It is linked: `part_of`, `waits_for`, and no double.
- [ ] New settings are named with their defaults, and every None is meant.
- [ ] It has a difficulty.
