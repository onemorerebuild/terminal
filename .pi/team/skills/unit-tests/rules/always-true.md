# An assert that is always true

Some asserts can not fail, whatever the code does: both sides come from the same place, or the condition also holds for every wrong result. They look strict and are empty.

## Wrong

Both sides are made by the code that is tested:

```rust
assert_eq!(parse(VALID).unwrap().font, parse(VALID).unwrap().font);
```

A condition that every outcome meets:

```rust
assert!(error.contains("size") || error.contains("font"), "{error}");
```

Any message about the font passes, also "font is not installed".

## Right

From `crates/settings/src/tests.rs`:

```rust
let error = parse("[font]\nsize = \"big\"").unwrap_err();

assert!(error.contains("expected f32"), "{error}");
assert!(error.contains("line 2, column 8"), "{error}");
```

Each assert names one thing the user has to be told. A message without the place fails.

In the ticket tools, say which reason you expect, not only that it is refused:

```ts
assert.match(refused({ Do: "None" }), /"Do" can not be None/);
```

## Check yourself

- [ ] Does the expected side come from somewhere else than the code under test?
- [ ] Is there no `||` in an assert, and no range that holds every outcome?
- [ ] For an error: would another error also pass?
- [ ] For a text search: is the text you search for absent when it goes wrong? Look at `VALID` and at the input, it may be there already.
