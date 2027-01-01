---
name: unit-tests
description: >
  Writes unit tests that notice when something breaks, for the Rust crates and the
  ticket tools. Use when writing, changing or reviewing a unit test, when a test
  fails, and when a ticket changes what the code does. Not for tickets that only
  change text, docs or the value of a setting.
load: auto
short: Writing unit tests that notice breakage
keywords: [unittest, unittests, tests, testing, testen, assert, asserts, assertion, mock, mocks]
paths:
  - "crates/**/*.rs"
  - ".pi/**/*.ts"
  - ".pi/**/*.sh"
---

# Unit tests

A test is there so that after a change, everything that worked still works. A test that cannot notice that something broke is not worth having: it costs time on every run, and says "fine" when it is not.

So the question for every test is: **which broken code would make this fail?** When you can not name it, the test proves nothing.

How tests are written and run in this repository, per crate and for the ticket tools: [references/how-tests-work-here.md](references/how-tests-work-here.md). Read it before your first test.

## What is tested

Logic that can go wrong, with its borders and wrong input. The ticket names no unit tests, you choose them.

Never made is a test:

- of a text or a default compared with itself;
- of another library;
- of how the code is built;
- of only what was played: it checks what the test or its stand-in put there, not what our code did with it.

A test does not use the network or wait for the clock.

## The way of working

Read the rules of a step before you do it.

1. **Plan.** Before any test code, one line for each thing that can go wrong for the user:

   ```
   Ticket says: <the sentence>
   Case:        <what is done, also the border, twice, at the same time, after a restart>
   Expected:    <what the user gets, from the ticket>
   Breaks if:   <the broken code that this test catches>
   ```

   Two lines with the same "Breaks if" are one test.
   - [rules/expected-from-the-ticket.md](rules/expected-from-the-ticket.md)
   - [rules/borders-twice-restart.md](rules/borders-twice-restart.md)
   - [rules/one-test-per-break.md](rules/one-test-per-break.md)
2. **Write the test,** with real parts, through what the callers use.
   - [rules/mock-only-what-cannot-be-real.md](rules/mock-only-what-cannot-be-real.md)
   - [rules/test-what-is-seen.md](rules/test-what-is-seen.md)
   - [rules/always-true.md](rules/always-true.md)
   - [rules/nothing-happened.md](rules/nothing-happened.md)
   - [rules/notices-nothing.md](rules/notices-nothing.md)
3. **Prove it by running it.** See it fail: before the bug is solved, or with the code broken on purpose. Then see it pass.
   - [rules/see-it-fail.md](rules/see-it-fail.md)
4. **A test that fails** says something is wrong. Find out what, do not bend the test.
   - [rules/never-weaken.md](rules/never-weaken.md)

## Where you go wrong by yourself

The most important first. Go through their lists before you commit.

| Pitfall | Rule |
|---|---|
| A test that notices nothing | [notices-nothing](rules/notices-nothing.md) |
| An assert that is always true | [always-true](rules/always-true.md) |
| "Nothing happened" as the only proof: a count of 0, an empty list | [nothing-happened](rules/nothing-happened.md) |
| A mock where the real thing is possible | [mock-only-what-cannot-be-real](rules/mock-only-what-cannot-be-real.md) |
| An expected value taken from the code | [expected-from-the-ticket](rules/expected-from-the-ticket.md) |
| Testing the inside | [test-what-is-seen](rules/test-what-is-seen.md) |
| Making a test weaker to get it green | [never-weaken](rules/never-weaken.md) |
| Only the normal case | [borders-twice-restart](rules/borders-twice-restart.md) |
| Many tests for the same thing | [one-test-per-break](rules/one-test-per-break.md) |
