# Taste is no mistake

You know how you would have written it, and every difference catches your eye. But another way that works is not wrong. A finding about taste makes the builder rewrite what was right, and a rewrite brings new mistakes.

Compare with the ticket and with the rules of the project, not with your own version. A rule that is written down, such as no setting fixed in the code, is not taste.

## Wrong

> Medium: a `match` would be cleaner than these two `if`s. `gather` would be a better name than `collect_rows`.

## Right

> No finding: both forms do the same, and the names say what they do.

And this one is not taste:

> High · new · the colour of the cursor is fixed in the code. What the user sees is a setting.

## Check yourself

- [ ] Does anything behave differently with your version? If not, drop it.
- [ ] Can you point at the line of the ticket or the written rule it goes against?
- [ ] Is it only "cleaner", "clearer" or "more usual"? Then drop it, unless you can show what the next change trips over.
