# In the second round, only check what you sent back

With the big things gone, smaller ones stand out. Report them now and the builder gets a new list each round, and the work never ends. What you let through the first time, you let through.

In a second round there are two questions:

1. Is each finding solved? Run what showed it, again. Then try its neighbours: a fix for the input you named is not a fix for the mistake.
2. Did the fix break something else? Read what changed since your last look, `git diff <last>..HEAD`, and who uses it.

Something breaking or high that you only see now is still reported, and you say that you missed it. Medium and low that were there the first time stay out.

## Wrong

> Both solved. While looking again: this comment could be shorter, and there is no test for an empty title.

## Right

> Both solved: the two tests that failed pass, and closing the last tab holds too. The fix touches `resize`, its three callers still pass. Good.

## Check yourself

- [ ] Did you run again what showed each finding, and not only read the fix?
- [ ] Is it the cause that was solved, or only your example?
- [ ] Is every new finding either breaking or high, or caused by the fix?
