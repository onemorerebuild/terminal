At most 300 words.

## What goes wrong (never None)

What someone sees, and when. For someone who does not read code.

## Steps (a list)

How to see it yourself, one step on each line.

## Should happen

What someone should see instead.

## Measured

How it was measured, and what came out. Say it when something was only read in the code.

## Do (never None)

The result, not the steps to get there.

## Changes (a list)

The files or parts that this will probably change, as read in the code. Each line starts with what changes, and says what else uses it, looked up in the code, or that nothing else does. The planner keeps work on the same parts apart.

## Feel first

What the user has to try and feel. The rest of the work does not wait for it. None when there is nothing to feel.

## Expected (never None, a list)

What someone notices, in trials and human tests. Each line is yes or no. What has to keep working for what else uses a changed part is a line here. It names no unit tests, the builder chooses those, also the one that fails before the bug is solved.
