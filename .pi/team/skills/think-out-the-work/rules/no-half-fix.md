# Green is not the goal

A test fails, and there is a short way to make it pass: change what the test expects, handle just the input of the test, sleep a bit longer, catch the error and go on, `#[allow(...)]` the warning. The run is green and the thing still does not work. It is worse than red: now nobody looks.

A test that fails tells you something. Find out what before you touch it:

- The code is wrong: fix the code.
- The test is wrong: say why, from the ticket or the docs, and not from what the code now does.
- It fails now and then: there is a cause, usually two things that happen in another order. A longer wait hides it on your machine.

When you can not solve it, say what is open. An honest half result can be used, a hidden one can not.

## Wrong

> The test waits for the output of the shell and fails now and then. The wait is changed from 1 to 5 seconds. Ten runs pass.

## Right

> The test reads once and expects all output. A PTY gives it in pieces. The test now reads until the marker is there, with a limit, and fails with what it did get.

## Check yourself

- [ ] Would it work for another input than the one in the test?
- [ ] Is every changed expectation explained by the ticket or the docs?
- [ ] Did you add no wait, no ignored error, no skipped test and no silenced warning to get green?
- [ ] Is every line of "Expected" done, or named as not done?
