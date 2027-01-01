# Never make a test weaker to get it green

A red test is the moment the tests are for. The quick way out is to bend the test: another expected value, `contains` instead of equal, a longer sleep, `#[ignore]`, the case removed. The break is then in the code with a green mark on it.

First find out which is true:

1. The code is wrong: repair the code.
2. The ticket asks for other behaviour than before: change the test to what the ticket says, and only that.
3. The test is wrong (it never matched what was promised): say why, with the sentence that shows it.

When you can not tell, it is not your choice: say it, and leave the test red.

## Wrong

A change made the screen after a resize end in an extra empty line, and `lines_follow_the_width` fails:

```rust
assert_eq!(screen(&vt).trim_end(), "01234\n56789");
```

Or, for a test that fails now and then:

```rust
#[ignore]
```

## Right

The assert stays. The resize is repaired.

A test that fails now and then has a real cause: two things at the same time, output in pieces, a fixed wait. Wait for the thing itself, as `read_until` and `until` do.

Such a test is solved or removed, and never run again until it is green. Remove it only when you looked and found no mistake in our code, and say in your report what you looked at.

## Check yourself

- [ ] Does each changed expected value follow from a line of the ticket?
- [ ] Is every case and assert that was there still there? Only a test that fails now and then, without a mistake in our code, is removed.
- [ ] Did you skip, ignore or lengthen a wait anywhere?
