# Name the cases of your own enum

`_ =>` also takes the case that is added next month. The compiler would have shown you every place to change, and now it is quiet.

## Wrong

```rust
fn button(button: MouseButton) -> Button {
    match button {
        MouseButton::Left => Button::Left,
        MouseButton::Middle => Button::Middle,
        _ => Button::Right,
    }
}
```

A new `MouseButton::WheelUp` is now a right click.

## Right

```rust
fn button(button: MouseButton) -> Button {
    match button {
        MouseButton::Left => Button::Left,
        MouseButton::Middle => Button::Middle,
        MouseButton::Right => Button::Right,
    }
}
```

Cases that do the same are named together: `Alert::Bell | Alert::Notification { .. } => {}`. The same goes for `matches!` and `if let .. else` on your own enum, and for `..` in a pattern that should notice a new field.

`_` is right where the cases have no end or are not ours: a `u8`, a `char`, a `&str`, or an enum of a crate marked `#[non_exhaustive]`, which does not compile without it.

## Check yourself

- [ ] Is the type of the `match` an enum? Then is every case named?
- [ ] If someone adds a case, does the compiler bring them here?
- [ ] Where `_` stays: is it right for a value you have never thought of?
