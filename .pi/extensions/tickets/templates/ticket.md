At most 300 words.

## Why (never None)

What is wrong or missing now, for someone who does not read code.

## Do (never None)

The result, not the steps to get there. Someone who knows nothing about it can start.

## Changes (a list)

The files or parts that this will probably change, as read in the code. Each line starts with what changes, and says what else uses it, looked up in the code, or that nothing else does. The planner keeps work on the same parts apart.

## Not included

What someone could expect, but is not part of this ticket. With the number of the ticket that does it.

## Settings

The new settings with their defaults, as they are in `config.toml`.

## Feel first

What the user has to try and feel. The rest of the work does not wait for it. None when there is nothing to feel.

## Expected (never None, a list)

What someone notices, in trials and human tests. Each line is yes or no. What has to keep working for what else uses a changed part is a line here. It names no unit tests, the builder chooses those.
