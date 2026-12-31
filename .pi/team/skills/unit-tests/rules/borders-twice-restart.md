# Not only the normal case

You test the call you had in mind while building: one, in order, with a usual value. That part you have thought about already. It breaks next to it. Go through these for every thing you test, and keep those that can happen:

- **Border:** 0, 1, empty, the last row, exactly the limit and one over it, a wide character, a very long line.
- **Twice:** the same event again. Told once, started once, nothing doubled.
- **At the same time:** two windows of pi, output while the user scrolls or selects, two threads and one lock.
- **After a restart:** what was written is read again, and what was running is gone.

## Wrong

Ticket: an update has at most 280 characters.

```ts
assert.equal(wrongUpdate("Tabs open and close."), undefined);
```

## Right

From `rules.test.ts`: exactly the limit, one over it, and empty.

```ts
assert.equal(wrongUpdate("a".repeat(280)), undefined);
assert.match(wrongUpdate("a".repeat(281))!, /281 characters/);
assert.match(wrongUpdate(" ")!, /empty/);
```

Twice, at the same time and after a restart have their examples there too: `a refused ticket is told once, and is gone from the queue when it leaves Approved`, `two processes that look at the same time start a ticket once`, `with two windows and after a restart nothing is lost or told twice`.

## Check yourself

- [ ] For a limit: exactly on it, and one over it?
- [ ] What happens the second time?
- [ ] Can it happen while something else runs? Is there a test where it does?
- [ ] Is something kept in a file or over time? Is it read back?
