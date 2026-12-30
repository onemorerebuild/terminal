# A test that notices nothing

The test runs the code and is green, and would be green too when the code does the wrong thing. It is worse than no test: everybody believes this part is watched. You write it without seeing it, because you check what is easy to reach (no error, something came back) instead of what the user was promised.

## Wrong

```rust
#[test]
fn lines_follow_the_width() {
    // ...
    vt.write(b"0123456789");

    assert!(vt.resize(3, 5).is_ok());
    assert!(!screen(&vt).is_empty());
}
```

A resize that cuts off the last five characters passes.

## Right

From `crates/vt/src/tests.rs`:

```rust
    vt.write(b"0123456789");

    vt.resize(3, 5).unwrap();
    assert_eq!(screen(&vt), "01234\n56789");

    vt.resize(3, 10).unwrap();
    assert_eq!(screen(&vt), "0123456789");
```

The whole screen, after each step. Lost, doubled or wrongly broken text fails it.

## Check yourself

- [ ] Can you name a change in the code that makes this test fail? Did you try it?
- [ ] Would an empty function body fail it? A function that returns its input, or always the same value?
- [ ] Do you compare the value itself, not only that there is one (`is_ok`, `is_some`, `!is_empty`, `length > 0`)?
- [ ] Do the asserts run? A loop over an empty list and an `if` around an assert check nothing.
