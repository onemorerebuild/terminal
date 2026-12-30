# "Nothing happened" proves nothing by itself

A count of 0, an empty list, `None`, "no error": this is also what you get when the code does nothing at all, when the setup is wrong, or when the event never arrived. "It is not allowed, so nothing comes" only means something when the same setup does give something once it is allowed.

## Wrong

From `crates/window/src/tests.rs`, what `font_does_not_shrink_to_nothing` does:

```rust
// font_size and font_step are both 14
view.key_down(&press, window, cx); // ctrl--
assert_eq!(view.text.font_size, px(14.));
```

This is also true when `ctrl--` does nothing at all. Alone, it can not tell "stops at the border" from "the key is dead".

## Right

Show first that the same key works, then that it stops. `key` presses it:

```rust
let key = |view: &mut TerminalView, window: &mut Window, cx: &mut Context<TerminalView>| {
    view.key_down(&key_down("ctrl--"), window, cx);
    view.text.font_size
};
view.font_step = px(4.);
assert_eq!(key(view, window, cx), px(10.));
assert_eq!(key(view, window, cx), px(6.));
assert_eq!(key(view, window, cx), px(2.));
assert_eq!(key(view, window, cx), px(2.));
```

Or run both sides in one loop, as `notification_of_a_program_is_shown_when_allowed` does:

```rust
for programs in [false, true] {
    // ...
    view.program_notifications = programs;
    // ...
    assert_eq!(shown, Vec::from_iter(expected)); // nothing, then one
}
```

A shared helper counts too: `bell_can_do_nothing` expects 0 from the same `ring` from which `bell_runs_the_command` gets 1.

## Check yourself

- [ ] Is there a case with the same setup where something does happen?
- [ ] Would this test fail when the input never reaches the code?
- [ ] Did what you wait for have the chance to happen (`run_until_parked`, `until`)?
