# One test for each way it can break

Five tests with other values that go through the same line catch what one catches. They take time to read, and one change in behaviour turns them all red. A case earns its place when some broken code passes all the others and fails on it.

## Wrong

```rust
#[test]
fn size_0_is_refused() { /* ... */ }
#[test]
fn size_minus_3_is_refused() { /* the same body */ }
#[test]
fn size_minus_100_is_refused() { /* the same body */ }
```

## Right

One test, and the values that differ in kind (`crates/settings/src/tests.rs`): 0 catches `>=` for `>`, -3 catches `!= 0`.

```rust
#[test]
fn font_without_size_is_refused() {
    for size in ["0", "-3"] {
```

Give the assert a message with the case (`"{size}"`, `"{error}"`), so the failure tells which one.

Look in `tests.rs` first: often a test for this exists, and one more line in it is enough.

## Check yourself

- [ ] For each case: which broken code does only this one catch?
- [ ] Are cases with the same body one test with a list?
- [ ] Does an existing test cover it already?
