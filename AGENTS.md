# HOW WE WORK:

   - Read PLAN.md and ARCHITECTURE.md before the first ticket.
   - Read WORKFLOW.md, we work like that. Only tickets that are Approved are built.
   - Build on `ticket/<number>-<name>`, made from the feature branch.
   - A ticket with a human test is only merged after I tested it.
   - Nothing personal is fixed in the code: fonts, colors and programs are settings,
 without hidden defaults.
   - Measure before you name a cause. Say it when you were wrong.
   - New ideas become a ticket, but not on tickets/ORDER.md until I say so.
   - Explain in simple words, with an example.

# RULES:

- One item get's build. Verified and committed.
- Before we build we understand, write down, and spec what we are going to do.
- Do not think i want something else as specifically stated, do not invent extra's.

# DEVENV:

Everything we need in a developer environment is done with https://devenv.sh.

# AGENTS.md

- Do not touch, or change this.

# DOCUMENTATION

- If writing documentation. 

1. Read the docs and understand them. 
2. Check what's still correct.
3. Remove old or outdated.
4. Add new pats.
5. Check if they are correct

Documentation should not grow bigger or older unless a new function is added.

# DO NOT OVERENGINEER:

- Do not, create extra logic or failsafes unless asked for.
- If something fails it should be proven by a unit test.
- Code should be clear, define it self, no or almost no comments needed.

# ONE TASK AT A TIME:

- This means: If we have scoped the issue, we discuss it. 
- We create tickets/items for the smallest work that can be done.
- We build every piece as a one, commit, merge into the feature branch.
- Full tests are only run on the feature branch, not every change.

# HANDOFF

- After a ticket is done you write a small handoff which contains:

1. What ticket is next.
2. Any real gotcha's, but only if really necesary.
3. The feature branch.

Nothing about other history, or tips and tricks for the next agent. 

# FIRST PLAN IS IN PLAN.md

Start by looking at [tickets/ORDER.md]

# COMMUNICATION:

- Dutch in chat, english in code/docs

