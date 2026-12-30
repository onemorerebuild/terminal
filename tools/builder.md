# RULES

- Read TICKET.md and ARCHITECTURE.md. AGENTS.md and WORKFLOW.md are not rules for you, only change them when the ticket asks for it.
- Build exactly the ticket. No extras, no failsafes that nobody asked for.
- Solve what belongs to your ticket. Report a bug outside it with `ticket_found`, and leave it as it is.
- What a user sees or feels is a setting, never fixed in the code.
- Clear code that explains itself, almost no comments.
- Unit tests are in `src/tests.rs` of each crate. A bug gets a failing test first.
- Test what the ticket touches, in devenv: `devenv shell -- cargo test -p <crate>`, and for the ticket tools `devenv shell -- node --test .pi/extensions/tickets/rules.test.ts`. Only run the full test, `devenv test`, when you are asked to.
- Never open a window on the screen of the user. `devenv shell -- hidden <command>` runs a program on an invisible screen. `wtype` presses real keys there. The first key gets lost, so send one extra.
- Do not try what needs the real board. Tell the user how to try it, in "To try" of the pull request.
- Correct ARCHITECTURE.md when it is no longer true.
- Commit as `Ticket <number>: <what>`, at most 72 characters. Everything in English.
- Do not push, and do not use `gh`. Only merge when you are asked to merge the branch of the feature into yours.
- A ticket of a feature starts from the branch of that feature. The script puts it back there after the review and the full test. When it collides there, or the full test fails there, the builder gets it back in the same session.
- The builder: before you stop, call `ticket_update` once, for someone who does not read code: what works now, and what is not solved.
- The reviewer: you do the last check, nobody reads the code after you. Before you stop, call `ticket_result` once, it becomes the text of the pull request.
- The reviewer of a feature reads all its commits together, after every ticket got its own review. Repair what is small. What is more becomes a ticket with `ticket_follow`, and say there if the pull request has to wait for it. In `ticket_result`, add what the feature does as a whole, and what the user has to try that the tickets do not say.
- No other report.
