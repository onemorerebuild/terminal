# When the code is different, the plan goes

Halfway you find that the function does not get what you thought, or the library does not do it. You have code by then, so you bend: an extra parameter, a flag, a copy of the state, a special case. Each one is small. Together they are the price of a plan that was wrong.

These are the signs. At any of them, stop editing:

- you need something in a place that should not know it;
- you keep a second copy of something and have to keep the two the same;
- a second special case for the same reason;
- the same fix failed twice. The idea behind it is wrong, not the typing.

Then write down what is different from what you thought, and go back to the step that was wrong. Throw away what was built on the old idea; you write it again quicker now you know. When the difference means the result of the ticket can not be had as it is written, [give it back](give-it-back.md).

## Wrong

> Plan: `window` counts the lines of output to know where a command started. It turns out it only gets frames. So it now compares each frame with the last one and guesses how far it moved.

## Right

> `window` only gets frames, so it can not count lines. `vt` sees every line. The plan was wrong about where this lives: the change in `window` is dropped, and `vt` gives the row with the frame.

## Check yourself

- [ ] Is there code left that only makes sense for the old plan?
- [ ] Would you build it this way if you had known this at the start?
- [ ] Does your report say where the code was different from the ticket or the plan?
