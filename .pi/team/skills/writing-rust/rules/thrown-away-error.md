# An error goes somewhere

`let _ =` and `.ok();` make the compiler quiet and the failure invisible. Later something does not work, and there is nothing to start looking from. `unwrap_or_default()` and `if let Ok(..)` without `else` do the same: an empty value looks like a real one.

## Wrong

```rust
let _ = self.terminal.scroll_viewport(ScrollViewport::Bottom);

let text = fs::read_to_string(&path).unwrap_or_default();
```

A settings file that cannot be read now looks like an empty one.

## Right

Pass it on:

```rust
self.terminal.scroll_viewport(ScrollViewport::Bottom)?;
```

Handle the one case that is fine, and only that one:

```rust
let text = match fs::read_to_string(&path) {
    Ok(text) => text,
    Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
    Err(error) => return Err(format!("{}: {error}", path.display())),
};
```

Sometimes there really is nothing to do: the other side of a channel is gone because the program is closing. Then the code says that, and it is clear which failure is meant:

```rust
if input.send(bytes).is_err() {
    // The writer stopped, so the shell is gone.
}
```

A channel that can be full is another thing. `try_send` fails when it is full and when it is closed. Say for both why it is fine to lose this message:

```rust
match redraw.try_send(()) {
    // Full: a redraw is waiting already. Closed: the window is gone.
    Ok(()) | Err(TrySendError::Full(())) | Err(TrySendError::Closed(())) => {}
}
```

## Check yourself

- [ ] Do you know every way this call can fail? Look it up, do not guess.
- [ ] For each way: is it fine that nobody ever hears of it?
- [ ] Is a missing value told apart from a failed read?
