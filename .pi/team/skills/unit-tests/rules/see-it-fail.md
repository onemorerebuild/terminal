# Prove it by running it: see it fail

A test you only saw green may be unable to fail: a wrong filter, a module that is not included, an assert that never runs. Reading it does not show this.

- **A bug:** write the test first, run it, and see it fail for the reason in the report. Only then repair the code.
- **New code:** after it passes, break the code on purpose: leave the line out, turn `>` into `>=`, return early. Run, see red, put it back. Then run again and check `git diff` that nothing of the break is left.

Read the failure. A test that fails on a typo, a missing helper or a panic in the setup has not shown anything.

## Wrong

> Added the test and the fix together. `cargo test -p settings` is green.

Nothing shows that the test would have been red without the fix.

## Right

> Test `font_without_size_is_refused` written. `devenv shell -- cargo test -p settings font_without`: 1 failed, `unwrap_err()` on `Ok`: size 0 is accepted, as reported.
> Fixed in `positive`. 1 passed.
> Changed `> 0.` to `>= 0.` for a moment: red again. Put back.

## Check yourself

- [ ] Did you see each new test red, for the right reason?
- [ ] Did the run count the test (`1 passed`, not `0 passed`)?
- [ ] Is the code you broke on purpose back?
