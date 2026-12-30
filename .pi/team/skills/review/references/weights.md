# The weights

Weigh by what happens to the user, not by how wrong the code looks.

| Weight | Means | Example, found on 30 December 2026 |
|---|---|---|
| **Breaking** | Something that worked is broken, or work of the user gets lost | With two windows open, one pi crashed (#100) |
| **High** | A line of the ticket does not work in normal use | Refining a ticket again failed when a ticket it waits for was closed already (#99) |
| **Medium** | It goes wrong in a rare case, or the next change will be harder | "- None" as a list was accepted where None is not allowed (#117) |
| **Low** | It can be nicer | The name of a test was not right any more (#120) |

## Why these

- **#100, breaking.** Both windows saw the file with news and both renamed it. The second one did not find it, and the error ended pi. A program that stops takes the session with it.
- **#99, high.** Refining again is an everyday step, and a ticket that was waited for is closed sooner or later. It did not work, but nothing else broke and nothing was lost.
- **#117, medium.** The ticket asked to refuse None, and it did. Only someone who writes it with a dash gets through. A line of the ticket that holds in normal use and fails for rare input is medium, not high.
- **#120, low.** The test checked the right thing. Only its name said less than it did.

## Choosing

Ask from the top, and take the first yes:

1. Did it work before and not now, or is something of the user gone?
2. Is a line of the ticket missing, or does the user meet this on an ordinary day?
3. Does it need something unusual to happen, or will it trip up the next one who changes this?
4. Else it is low, or it is taste and not a finding.

When you are between two, you have not tried enough to know how it is met. Find out, do not take the heavier one.
