# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day |
| Refine | main agent | Writes the ticket: do, settings, expected. The user reads it |
| Approved | user | Only these are built. Approve with `/ticket` or on the board |
| Building | by itself | Sonnet builds, a fresh Opus reviews and fixes, `devenv test` must pass |
| Testing | user | A pull request waits. Merge it with a merge commit |
| Done | by itself | Worktree and branch are removed |

**The main agent**

- Uses the `ticket_` tools, never `gh`. What they accept is short on purpose.
- Gets a message when tickets are ready to review, merged, or stopped. When they are ready it reads every commit, runs all tests and measures the speed.
- Gives the user one short list to test, with one script when typing is a lot of work.
- Ends a round where the user has to feel how something works.
- Makes a ticket in Ideas for what it notices along the way.

**Builders and reviewers**

- Only see the code, ARCHITECTURE.md and TICKET.md, and follow `tools/builder.md`.
- Only one agent works in a worktree. The worktrees and logs are in `~/.worktrees/terminal`.

**Everyone**

- Never opens a window on the screen of the user. `hidden <command>` in devenv runs it on an invisible screen.
- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
