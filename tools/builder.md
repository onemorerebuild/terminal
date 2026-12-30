# RULES

- Read TICKET.md and ARCHITECTURE.md. You need no other documents.
- Build exactly the ticket. No extras, no failsafes that nobody asked for.
- Solve what belongs to your ticket. Report a bug outside it with `ticket_found`, and leave it as it is.
- What a user sees or feels is a setting, never fixed in the code.
- Clear code that explains itself, almost no comments.
- Unit tests are in `src/tests.rs` of each crate. A bug gets a failing test first.
- Test what the ticket touches, in devenv: `devenv shell -- cargo test -p <crate>`. Only run the full test, `devenv test`, when you are asked to.
- Never open a window on the screen of the user. `devenv shell -- hidden <command>` runs a program on an invisible screen. `wtype` presses real keys there. The first key gets lost, so send one extra.
- Correct ARCHITECTURE.md when it is no longer true.
- Commit as `Ticket <number>: <what>`, at most 72 characters. Everything in English.
- Do not push or merge, and do not use `gh`.
- Before you stop, call `ticket_update` once, for someone who does not read code: what works now, and what is not solved.
- Only for the reviewer: you do the last check, nobody reads the code after you. Your `ticket_update` also says what the user has to try, it becomes the text of the pull request.
- No other report.
