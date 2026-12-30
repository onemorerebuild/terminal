# The second time is a pattern

Solving the same mistake ticket by ticket keeps it coming. When you meet a kind of mistake for the second time, in the open tickets or against one that was solved (`git log`), propose a skill (for what takes judgement) or a linter (for what a program can see), see #126. Name both tickets. Two bugs in the same part are not yet the same mistake.

## Wrong

"#61 and #74 are both bugs in the settings, so settings needs a skill."

## Right

"#61 and #74: both times a new setting got a default in the code and not in `config.toml`. Proposal: a linter that refuses that."

## Check yourself

- [ ] Is it the same mistake, not only the same place?
- [ ] Are both numbers named?
- [ ] Is it a proposal, and did you build nothing?
