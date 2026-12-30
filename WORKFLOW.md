# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day. Also what agents find |
| Backlog | user, or main agent when the user says so | We want this, but not now |
| Next | user | Start here: the main agent works it out, from top to bottom |
| Refined | main agent | Writes the ticket in the template of its kind, and which tickets it waits for. The user reads it |
| Approved | user | Only these are built, by themselves while pi is open. From top to bottom, but what others wait for goes first. Approve with `/ticket` or on the board |
| Building | by itself | Sonnet builds, a fresh Opus reviews and fixes. A ticket of a feature stays here when it is built |
| Testing | user | A pull request waits. It says what to try. Merge it with a merge commit |
| Done | by itself | Worktree and branch are removed |

**A ticket of a feature**

- The feature has a branch, made from `main` when its first ticket starts. Every ticket of it has its own branch and worktree, made from that branch.
- After the review and the full test, a script puts the ticket in the branch of the feature, with a merge commit, and runs the full test there. The ticket stays in Building, `ticket_list` shows `(built)`. Its worktree and branch are removed.
- When it collides with another ticket, it goes back to the same session of the builder, with the files that collide. The comment of the agents says that the order was wrong. Then it is reviewed and tested again.
- When the full test of the branch of the feature fails, the ticket that was put in last is taken out again and goes back to its builder.
- It can start when what it waits for in the same feature is built. What it waits for outside of the feature has to be merged in `main`.
- A ticket without a feature starts from `main` and gets its own pull request.

**The main agent**

- Talks with the user about what is wanted, and works out an idea when they ask for it or put it in Next. When something is not clear, it asks first.
- Does not read the tickets before every answer, or propose which one is next. The user decides that on the board.
- Only acts by itself on a message that something stopped, or that a ticket is in Next. It hears the rest with the next message of the user.
- Does not check pull requests, that is for the review agent.
- Uses the `ticket_` tools, never `gh`. The templates are in `.pi/extensions/tickets/templates`, with their limits. The user can change them.
- Makes a ticket in Ideas for what it notices along the way. What it finds or measures goes in the ticket right away, not only in the chat.
- Works out small bugs together in one round. Then the user decides which go in one feature, and which stay without one.
- Builds nothing. Agents build everything, also `.pi`, `tools` and this file.
- Writes the handoff in the chat: only what the user has to try, and a gotcha if there is one.

**Builders and reviewers**

- Follow `tools/builder.md`, and see all files. AGENTS.md and this file are not rules for them, they only change them when the ticket asks for it.
- Do not try what needs the real board, that goes in "To try" of the pull request.
- Test what the ticket touches. The full test is for CI. Until CI is there, the chain runs it.
- Solve what belongs to their ticket. The rest they report with `ticket_found`, as a bug in Ideas.
- The reviewer does the last check, and gives the text of the pull request with `ticket_result`.
- Only one agent works in a worktree. The worktrees and logs are in `~/.worktrees/terminal`.

**Everyone**

- Never opens a window on the screen of the user. `hidden <command>` in devenv runs it on an invisible screen. The first key of `wtype` gets lost there, so send one extra.
- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
