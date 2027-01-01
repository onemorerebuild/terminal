# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day. Also what agents find |
| Backlog | user, or host when the user says so | We want this, but not now |
| Next | user | Work this out |
| Refined | refiner | Written out, for the user to read |
| Approved | user | Only these are built. Approve with `/ticket` or on the board |
| Building | by itself | A builder works on it |
| Checking | by itself | CI runs the full test, or a reviewer reads. A built ticket of a feature stays here |
| Review | user | The pull request is open. It says what to try. Merge it with a merge commit |
| Done | by itself | Merged. Worktree and branch are removed |
| Stopped | user | It needs the user. It goes on after an answer in the chat, or when dragged to Approved |

A ticket moves when the step starts. When GitHub refuses that, the work goes on, and the column is made right later.

## Where things are

- `.pi/team/profiles`: who does what. `everyone.md` counts for all of them.
- `.pi/team/skills`: how they do it.
- `.pi/team/settings.json`: models for each difficulty and step, how many agents work at once, and all waiting times and limits.
- `.pi/extensions/tickets`: the scripts, with the ticket templates in `templates`. The user can change those.
- `~/.worktrees/terminal`: the worktrees, logs and progress log.

## From idea to merge

1. **Refine.** When nothing was added to Next for a while, the refiner writes out all of it. Then the planner sets the order and what waits for what.
2. **Approve.** A feature that is approved approves its tickets in Refined, and moves to Building. A single ticket can be approved before the rest is worked out.
3. **Build.** It starts by itself while pi is open, from the top, but what others wait for goes first. Agents build everything, also `.pi` and this file.
4. **CI.** A script checks the commits and pushes the branch. Work that it refuses goes back to the builder once.
5. **Review.** A fresh agent reads it. Some difficulties have none.
6. **Pull request.** For a feature, or for a ticket without one. Only the user merges.

**When it does not go well**

- A test that fails is tried again, then also on the commit that the ticket started from. Failing there too, it is not the ticket, and the user hears it. A test that fails and then passes becomes a bug in Ideas.
- Red CI goes back to the same builder. After `red_before_new_builder` times, or two reviews that are not good, a new builder gets it, one difficulty higher. When that one fails as often, or a third review is not good, it stops.
- When CI itself fails, it is tried once more. Then it stops.
- What changed after a review goes through CI again first.
- An agent that stops halfway is started again once. One that was running when the computer stopped is not.
- A ticket that stops does not stop the others.

## At the same time

- Builders and reviewers count together. A ticket has no place while CI tests it. What is further goes before a new build.
- Only one agent works in a worktree.

## A ticket of a feature

- The feature has a branch, made from `main` when its first ticket starts. Each ticket has its own branch, made from that one. A ticket without a feature starts from `main`.
- It can start when what it waits for in the same feature is built. What it waits for outside the feature has to be merged.
- After the review, a script merges it with the branch of the feature. CI tests that before the branch gets it, so nothing starts from something untested. Tickets go in one at a time.
- When it collides or CI is red, it goes back to its builder.

## The pull request of a feature

- It comes when all its open tickets are built. First a reviewer reads all commits together. What is serious becomes a ticket in the feature, in Refined, and the pull request waits for it. The rest goes to Ideas.
- It closes the feature and its tickets. A feature that the user did not approve keeps its column.
- It comes earlier when the user says so, or when a built ticket has something under "Feel first". It then closes only what is in it, and the feature goes on after the merge. After "Feel first", nothing more of the rest starts until then.
- While it is not merged, the next one of that feature waits.
- When its review or test stops, it is tried again after another ticket of the feature is built, or when the user says so.

## What reaches the user

- What needs the user comes in the chat, one thing at a time, when it is quiet. What stopped does not wait that long.
- A comment under a ticket is answered there, by the refiner or the host. While a ticket is being built, its text stays.
- The keeper tidies Ideas and Backlog when little is left to do, when much is new there, or when the user asks. It proposes, the user decides.
- The progress log is written by itself. A mistake that comes back becomes a proposal for a rule or a linter.

## For everyone

- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
