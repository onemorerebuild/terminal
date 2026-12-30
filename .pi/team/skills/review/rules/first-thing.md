# Give all of it the first time

One good finding feels like the job is done. It goes back, the builder solves it, you look again and see the second one. Every round costs a turn, and after a few of them someone else has to build it or the user has to decide.

Finish your whole list before you report. A finding is a reason to look further: the same mistake is often made twice, and what was not tried in one place was not tried in the next.

## Wrong

> High: closing the first tab crashes. Sending it back.

## Right

> Three findings. High: closing the first tab crashes. High: closing a tab that is not active moves the focus. Low: `config.toml` does not name the new key.
> All other lines of the list were tried and hold.

When one finding stops you from trying the rest, such as code that does not build, say what you could not try.

## Check yourself

- [ ] Did every line of your list get an answer?
- [ ] For each finding: did you search for the same mistake elsewhere?
- [ ] Is each one complete: what is wrong, where, how you saw it, what should happen?
