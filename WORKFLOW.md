# WORKFLOW

1. **Talk:** we decide together what a function must do.
2. **Refine:** the main agent fills in the ticket: do, settings, expected.
3. **Approve:** the user reads the tickets. Only `Approved` tickets are built.
4. **Build:** `chain <tickets>` builds them one after another in the background, each in its own worktree in `~/.worktrees/terminal`.
   - Sonnet medium builds, with the unit tests.
   - A fresh Opus medium reviews and fixes. A bug is first proven with a failing test.
   - `devenv test` must pass, otherwise the chain stops.
5. **Check:** the main agent gets a message when the chain is done or stops. It reads every commit, runs all tests and measures the speed.
6. **Test:** the user gets one short list, with ready made files in `/tmp` when typing is a lot of work.
7. **Finish:** only after the user approves. `finish <tickets>` merges them, moves them to `tickets/archive/` and removes their worktrees and branches. What we noticed goes to `tickets/FINDINGS.md`.

- Prompts are short: only the ticket and what to do with it.
- Builders and reviewers only get `tools/builder.md`, the code, ARCHITECTURE.md and their own ticket. Their worktree does not show the rest.
- End a round where the user has to feel how something works.
- Only one agent works in a worktree.
- Agents never open a window on the screen of the user, also the main agent. They use `hidden <command>` in devenv.
- The user tests with one script. It asks for each function if it is good, and the main agent reads the answers.
- The reports are in `~/.worktrees/terminal/logs`. The message comes from `.pi/extensions/chain-signal.ts`.
