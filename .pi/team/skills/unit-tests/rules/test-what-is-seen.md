# Test what is seen, not the inside

A test on a private field, on the order of inner calls or on which helper was used fails when the code is rearranged and works, and passes when the field is right but what the user gets is not. Go in where the user or the caller goes in (bytes, keys, a settings text, the public function) and look where they look (screen, frame, bytes for the shell, the returned value, the file).

## Wrong

Ticket: a ticket that is refused is told once.

```ts
putRefused(queue, refused([ticket], "me"), 0);
assert.deepEqual(queue.refused, ["#1 is not built: ..."]);
```

The list can be right while the user is told twice.

## Right

From `rules.test.ts`, what is told:

```ts
putRefused(queue, refused([ticket], "me"), 0);
assert.equal(tellAll(queue).length, 1);
putRefused(queue, refused([ticket], "me"), MINUTE);
assert.equal(queue.items.length, 0);
```

Some tests here set or read a field of `TerminalView` because nothing outside shows it, such as the font size. That is the last resort: first look for what comes out.

## Check yourself

- [ ] Would the test still pass after a rewrite that behaves the same?
- [ ] Is what you assert something the user sees, or that another part receives?
- [ ] Did you make something public only for the test? Test through the caller.
