# Real bugs, then the next milestone, then the rest

By yourself you rank by what sounds interesting or is easy to do. The order is the one of the planner (#130):

1. **Real bugs:** something goes wrong that someone saw, or that was measured.
2. **The next milestone:** what the first open milestone on GitHub needs: `gh api repos/onemorerebuild/terminal/milestones --jq '.[0] | .title, .description'`.
3. **The rest.**

A ticket with the type Bug that nobody saw happen, "could go wrong when", is not a real bug yet.

## Wrong

1. A theme picker. 2. Splits. 3. The shell hangs when you close the window.

## Right

1. The shell hangs when you close the window: a real bug. 2. Splits: the next milestone, the core. 3. A theme picker: the rest.

## Check yourself

- [ ] Was every "real bug" seen or measured?
- [ ] Did you look up the next milestone, and not take it from memory?
- [ ] Is nothing of a later group above an earlier one?
