# The expected value comes from the ticket, not from the code

You read the code, or run it, and copy what it gives into the assert. The test then says "the code does what the code does", bug included, and whoever solves the bug later sees a red test and thinks they broke something. Write the expected value before you look at the output: from the ticket, from the protocol (the escape sequence, git) or worked out by hand.

## Wrong

Ticket: an error names the size that is not larger than 0. The test was written from the output:

```rust
let error = parse("[font]\nsize = -3").unwrap_err();
assert_eq!(error, /* pasted from the failed run */);
```

Or the expectation is computed the way the code computes it:

```rust
let expected = STANDARD.encode("hello");
assert_eq!(question.answer("hello"), [b"\x1b]52;c;", expected.as_bytes(), b"\x07"].concat());
```

## Right

Written out, from the protocol (`crates/vt/src/tests.rs`):

```rust
assert_eq!(question.answer("hello"), b"\x1b]52;c;aGVsbG8=\x07");
```

And from the promise (`crates/settings/src/tests.rs`):

```rust
for size in ["0", "-3"] {
    let error = parse(&format!("[font]\nsize = {size}")).unwrap_err();

    assert!(error.contains("is not larger than 0"), "{error}");
}
```

When the code gives something else than the ticket says, the code is wrong or the ticket is unclear. Never change the expected value to the output to find out which.

## Check yourself

- [ ] Can you point at the sentence of the ticket, or the rule of the protocol, for each expected value?
- [ ] Did you write it down before you saw the output?
- [ ] Is it a literal value, not a copy of the calculation in the code?
