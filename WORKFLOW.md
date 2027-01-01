# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day. Also what agents find |
| Backlog | user, or main agent when the user says so | We want this, but not now |
| Next | user | Start here: the main agent works it out, from top to bottom |
| Refined | main agent | Writes the ticket in the template of its kind, and which tickets it waits for. The user reads it |
| Approved | user | Only these are built, by themselves while pi is open, several at the same time. From top to bottom, but what others wait for goes first. Approve with `/ticket` or on the board. A feature that is approved approves its tickets in Refined, and moves to Building |
| Building | by itself | A builder works on it. What goes back to the builder comes back here |
| Checking | by itself | CI runs the full test, or a fresh agent reviews. A ticket of a feature stays here when it is built |
| Review | user | The pull request is open. It says what to try. Merge it with a merge commit |
| Done | by itself | Merged. Worktree and branch are removed |
| Stopped | user | It cannot go on without the user. It goes on after an answer in the chat, or when the user drags it to Approved |

- A ticket moves when the step starts. When GitHub refuses that, the work goes on, and the column is made right later.
- A feature is in Building while its tickets are built, in Checking while the whole is reviewed, and then in Review with its tickets. A feature that the user did not approve keeps its column, also when a ticket under it is built.

**At the same time**

- Up to `agents_at_once` agents work, set in `.pi/team/settings.json`. Builders and reviewers count together. A ticket has no place while CI tests it, so the next one starts. When CI answers, it goes before a new build.
- When something is approved and not blocked, and there is room, the next one starts. The review of a feature goes before a new build.
- Only one agent works in a worktree. Tickets are put in the branch of a feature one at a time, and not while that feature is reviewed.
- One that stops does not stop the others. A ticket starts once, also with two windows of pi and after a restart. One that was running when the computer stopped is not started again by itself.

**CI**

- A ticket goes: builder, CI, reviewer, and then the branch of its feature, or its pull request. When the builder is done, a script checks the commits and pushes the branch. A script watches CI, also after pi is closed and opened again.
- Green: the reviewer starts. Red: back to the same session of the builder, with only the mistakes. That is no round of the reviewer.
- After `red_before_new_builder` times red (in `.pi/team/settings.json`) a new builder gets it, one difficulty higher. When that one is red as often, it stops for the user.
- When CI itself fails, such as a network that is gone, it is tried once more without an agent. Then it stops for the user.
- What changed after a review goes through CI again first.

**A ticket of a feature**

- The feature has a branch, made from `main` when its first ticket starts. Every ticket of it has its own branch and worktree, made from that branch.
- A ticket can be approved by itself, before the rest is worked out. When one stops, only what waits for it waits.
- After the review, a script merges the ticket with the branch of the feature, and CI tests that. Only when it is green, the branch gets the merge commit, so no other ticket starts from something untested. The ticket stays in Checking, `ticket_list` shows `(built)`. Its worktree and branch are removed.
- When it collides with another ticket, it goes back to the same session of the builder, with the files that collide. The comment of the agents says that the order was wrong. Then it is tested and reviewed again.
- When CI is red on that, the branch stays as it was, and the ticket goes back to its builder.
- It can start when what it waits for in the same feature is built, or in Review. What it waits for outside of the feature has to be merged in `main`.
- A ticket without a feature starts from `main` and gets its own pull request.

**The pull request of a feature**

- One to `main`, when all its open tickets are built. First a new reviewer, set with `feature_review` in `.pi/team/settings.json`, reads all commits together. CI was green on each commit that the branch got.
- What the reviewer can not repair becomes a ticket in the feature, in Refined. The reviewer says if the pull request waits for it.
- It closes the feature and all its tickets. They go to Review together, and to Done after the merge. Only the user merges.
- It comes earlier when the user says so (`ticket_deliver`), or when a built ticket has something under "Feel first". It then closes only what is in it, and the feature stays open, and goes back to Building after the merge. After "Feel first" is built, no more of the rest starts until the merge. What already runs beside it is still finished.
- While a pull request of a feature is not merged, the next one waits.
- When the review or the test of the whole stops, it is not tried again until a ticket of the feature is built, or the user says `ticket_deliver`.

**The main agent**

- Talks with the user about what is wanted, and works out an idea when they ask for it or put it in Next. When something is not clear, it asks first.
- Does not read the tickets before every answer, or propose which one is next. The user decides that on the board.
- Only acts by itself on a message that something stopped, or that a ticket is in Next. It hears the rest with the next message of the user.
- Does not check pull requests, that is for the review agent.
- Uses the `ticket_` tools, never `gh`. The templates are in `.pi/extensions/tickets/templates`, with their limits. The user can change them.
- Makes a ticket in Ideas for what it notices along the way. What it finds or measures goes in the ticket right away, not only in the chat.
- Works out small bugs together in one round. Then the user decides which go in one feature, and which stay without one.
- Builds nothing. Agents build everything, also `.pi` and this file.
- Writes the handoff in the chat: only what the user has to try, and a gotcha if there is one.

**Builders and reviewers**

- Follow their profile in `.pi/team/profiles`, and see all files. AGENTS.md and this file are not rules for them, they only change them when the ticket asks for it.
- Do not try what needs the real board, that goes in "To try" of the pull request.
- Test what the ticket touches. The full test is for CI.
- Solve what belongs to their ticket. The rest they report with `ticket_found`, as a bug in Ideas.
- The reviewer does the last check, and gives the text of the pull request with `ticket_result`.
- Only one agent works in a worktree. The worktrees and logs are in `~/.worktrees/terminal`.

**Everyone**

- Never opens a window on the screen of the user. `hidden <command>` in devenv runs it on an invisible screen. The first key of `wtype` gets lost there, so send one extra.
- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
