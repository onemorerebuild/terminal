# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day |
| Refine | main agent | Writes the ticket: do, settings, expected, and which tickets it waits for. The user reads it |
| Approved | user | Only these are built, by themselves while pi is open. From top to bottom, but what others wait for goes first. Approve with `/ticket` or on the board |
| Building | by itself | Sonnet builds, a fresh Opus reviews and fixes |
| Testing | user | A pull request waits. It says what to try. Merge it with a merge commit |
| Done | by itself | Worktree and branch are removed |

**The main agent**

- Makes plans with the user: talks about what is wanted, and works out an idea to Refine when the user asks for it.
- Does not read the tickets before every answer, and does not propose which one is next. The user decides that on the board.
- Only acts by itself on a message: something stopped, or a ticket with the label `tools` is approved. It hears the rest with the next message of the user.
- Does not check pull requests. That is for the review agent.
- Uses the `ticket_` tools. What they accept is short on purpose.
- Makes a ticket in Ideas for what it notices along the way.
- Does not build, except tickets with the label `tools`: what builders cannot see. `ticket_start` makes a worktree for that, and `ticket_finish` does the rest: review, tests and pull request.
- Never uses `gh`.
- Writes the handoff in the chat: what the user has to try, and a gotcha if there is one.

**Builders and reviewers**

- Follow `tools/builder.md`, and only see the code, README.md, ARCHITECTURE.md and TICKET.md. AGENTS.md and this file are not for them.
- Test what the ticket touches. The full test is for CI. Until CI is there, the chain runs it.
- Solve what belongs to their ticket. The rest they report with `ticket_found`, as a bug in Ideas.
- The reviewer does the last check, and says what works now and what the user has to try.
- Only one agent works in a worktree. The worktrees and logs are in `~/.worktrees/terminal`.

**Everyone**

- Never opens a window on the screen of the user. `hidden <command>` in devenv runs it on an invisible screen. The first key of `wtype` gets lost there, so send one extra.
- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
