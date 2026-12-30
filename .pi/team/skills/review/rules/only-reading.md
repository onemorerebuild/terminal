# Try it, reading is no proof

Code that reads well is the code you would have written, with the same things forgotten. You follow the case the writer had in mind and it holds. "Looks good" says that you read it, and nothing about what it does.

Try what you wrote down:

- `devenv shell -- cargo test -p <crate>`, and for the ticket tools `devenv shell -- node --test .pi/extensions/tickets/rules.test.ts`;
- a test of your own for the case the tests do not have. Tests that were green before and after the change say nothing about it;
- take the change out, and see that the new test fails. A test that passes without the change proves nothing;
- `devenv shell -- hidden <command>` for what has to be seen or typed.

What needs the real board you do not try. Say that you did not, and how the user can.

## Wrong

> Looks good. The tests pass, and the new function handles the empty case.

## Right

> A test with an empty part written as `- None`, in a part that may not be None: it is accepted. The tests of the builder only try `None`.

## Check yourself

- [ ] Can you name, for each line of "Expected", what you ran and what came out?
- [ ] Did you try input the builder did not: empty, twice, very long, two at once, after a restart?
- [ ] Did the new test fail without the change?
- [ ] Are your own trials gone from the worktree?
