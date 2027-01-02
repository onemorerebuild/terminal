# WORKFLOW

Tickets are issues on GitHub. Their status is the column on the [board](https://github.com/orgs/onemorerebuild/projects/1).

| Column | Who | What |
|---|---|---|
| Ideas | anyone | Maybe, some day. Also what agents find |
| Backlog | user, or host when the user says so | We want this, but not now |
| Next | user | Work this out. By itself only comes the bug of an unreliable test, and from the planner a ticket in Ideas or Backlog that one in Refined or Approved waits for, or a feature that it made |
| Refined | refiner | Written out, for the user to read |
| Approved | user | Only these are built. Approve with `/ticket` or on the board |
| Building | by itself | A builder works on it |
| Checking | by itself | CI runs the full test, or a reviewer reads. A ticket in `dev` stays here until its pull request opens |
| Review | user | The ticket is in the open pull request to `main`. That says what to try. Merge it with a merge commit when you hear that it is ready |
| Done | by itself, or user | It is on `main`, and closed. Dragging a ticket here closes it too |
| Stopped | user | It needs the user. It goes on after an answer in the chat, or when dragged to Approved |

A ticket moves when the step starts. When GitHub refuses that, the work goes on, and the column is made right later.

## Workflows of the project

The board does some things by itself. These switches are set in the browser: the [board](https://github.com/orgs/onemorerebuild/projects/1), the menu with the three dots, Workflows. These are the ones we know of, the page can have more.

| Workflow | Switch | Why |
|---|---|---|
| Item closed | on, sets Done | A closed issue goes to Done |
| Auto-close issue | on, for the status Done | Dragging a ticket to Done closes its issue |
| Auto-add to project | on, for the repository `terminal`, only issues | Every new issue comes on the board. One from someone else has no column, and is in "No Status" |
| Item added to project | off | It gives each new card a column, and could do that after our tools already chose one |

## Where things are

- `.pi/team/profiles`: who does what. `everyone.md` counts for all of them.
- `.pi/team/skills`: how they do it.
- `.pi/team/settings.json`: models for each difficulty and step, how many agents work at once, and all waiting times and limits.
- `.pi/extensions/tickets`: the scripts, with the ticket templates in `templates`. The user can change those.
- `~/.worktrees/terminal`: the worktrees, logs and progress log.

## From idea to merge

1. **Refine.** When nothing was added to Next for a while, the refiner writes out all of it.
2. **Check.** A fresh agent reads each ticket that came in Refined, with only the text and the code. What it finds goes back to the refiner once. Then it looks once more, and what is still open is put under the ticket for the user. It changes no ticket. When the check fails, the round goes on, and the user hears which tickets were not checked.
3. **Plan.** The planner gives each new ticket its place: under a feature that exists, under a new one, or alone. It sets the order and what waits for what. Then the user hears that there is something to read.
4. **Approve.** A feature that is approved approves its tickets in Refined, and moves to Building. A single ticket can be approved before the rest is worked out.
5. **Build.** It starts by itself while pi is open, from the top, but what others wait for goes first. Agents build everything, also `.pi` and this file.
6. **CI.** A script checks the commits, and merges the ticket with `dev` beside it. CI tests that commit. Work that the script refuses goes back to the builder once.
7. **Review.** A fresh agent reads it, once. Some difficulties have none.
8. **Into `dev`.** The commit that CI tested becomes `dev`.
9. **Pull request.** From `dev` to `main`, one at a time. Only the user merges, and the work does not wait for it.

**When it does not go well**

- A test that fails is tried again, then also on the commit of `dev` that it was merged with. Failing there too, it is not the ticket, and the user hears it. A test that fails and then passes is not left like that: its ticket goes on, and its bug goes to Next by itself, also from Ideas or Backlog. The builder of the bug solves the test, or removes it when there is no mistake in our code. It is never run again until it is green.
- Red CI goes back to the same builder. After `red_before_new_builder` times a new builder gets it, one difficulty higher. When that one fails as often, it stops.
- When CI itself fails, it is tried once more. Then it stops.
- What the review finds breaking or high goes back to the builder. After CI it goes into `dev` without a second review, and a review never stops a ticket. Medium and low go to Ideas.
- An agent that stops halfway is started again once.
- What stands still is tried again once by itself, for each step of a ticket. Then nobody gets a message, it is under the ticket and in the progress log:
  - When nothing runs for a ticket that should be built, reviewed or tested, or for what is in Next, that step starts again with the work that is there. So an agent that was running when the computer stopped goes on when pi is open again.
  - An agent over its longest time is stopped, and goes on in its own session. One that was already started again counts as tried.
  - CI over its longest time is stopped and started again.
- When it stands still again, the message says that it was tried again.
- A ticket that stops does not stop the others.

## At the same time

- Builders and reviewers count together. A ticket has no place while CI tests it. What is further goes before a new build.
- Only one agent works in a worktree.

## The branch `dev`

- All work goes into `dev`. A ticket starts from the newest `dev`, as soon as what it waits for is in there.
- A feature is only a name for tickets that belong together. What waits for a feature waits until everything under it is in `dev`.
- When `dev` moved after the test, a script merges the ticket again and CI tests it again, without a new review.
- When it collides, it goes back to its builder.
- What the user has to feel does not stop the rest.

## The pull request to `main`

- It goes from the branch `to-main`, and stays on one commit of `dev`. It says which tickets are in it, what works now and what to try.
- You hear that it is ready when every check is done, none failed, and it does not collide with `main`. A check that ends as "neutral" or "skipped" is good.
- A check that fails is run once more. When it fails again, you hear which one.
- Checks that run longer than the longest time of `CI` in `settings.json` stand still. They are stopped and run again once.
- When it collides, you hear nothing. The builder of a ticket in `dev` brings `main` into `dev`, and CI tests that, without a new review. Then the open pull request goes to that commit of `dev`. Only then does it change while it is open.
- The next one opens by itself after the merge, with what came in `dev` meanwhile.
- When the user closes it without a merge, the next one opens when there is something new in `dev`. What was in the closed one is in there too.
- Each ticket in it has `Closes` before its number, so GitHub links them and closes them at the merge. A ticket whose builder still brings `main` into `dev` has none.
- Every minute a script looks in git what is on `main`. Those tickets go to Done. It also closes what GitHub left open.
- A feature goes to Done when no ticket under it is open any more. An Action, `close-feature.yml`, looks at that when a ticket is closed, also when pi is closed. It closes the feature as completed, or as not planned when all its tickets were. The script above closes it too when its last ticket comes on `main`.

## What reaches the user

- What needs the user comes in the chat, one thing at a time, when it is quiet. What stopped does not wait that long.
- A comment under a ticket is answered there, by the refiner or the host. While a ticket is being built, its text stays.
- The keeper tidies Ideas and Backlog when little is left to do, when much is new there, or when the user asks. It proposes, the user decides.
- The progress log is written by itself. A mistake that comes back becomes a proposal for a rule or a linter.

## The new engine

It takes the tickets in the column `Engine` of the board through `engine/flow.yaml`, also when pi is closed. A ticket there needs what an approved one needs, and you merge its pull request to `main` yourself.

| What | Command, in the main folder |
|---|---|
| Install and start, also after a change of the engine on `main` | `engine/install.sh` |
| See every ticket | `devenv shell -- node engine/main.ts status` |
| Let a ticket that waits for you go on | drag it out of `Engine` and back, or `devenv shell -- node engine/main.ts again <ticket> "<answer>"` |
| See what the engine says | `journalctl --user -u terminal-engine` |
| Stop it | `systemctl --user disable --now terminal-engine` |

Running agents go on while it starts again or is stopped.

## For everyone

- Everything on GitHub is public.
- Work for this project stays in its own folder, git uses another account elsewhere.
