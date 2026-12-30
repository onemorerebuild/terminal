# Hold a lock for as short as you can

While one thread holds the lock of `vt`, the others wait: no drawing, no keys, no output. The lock lives as long as its guard, and that is often longer than it looks. `ARCHITECTURE.md` says what each thread may do while holding it: nobody draws, reads from `pty` or writes to `pty`.

## Wrong

A guard in the scrutinee of a `match` lives until the end of the `match`. So does one in `if let`, `while let` and `for`, for their body:

```rust
match vt.lock().selected_text()? {
    Some(text) => pty.write(text.as_bytes())?, // still locked
    None => {}
}
```

`vt.lock()` again inside that block never returns: our lock cannot be taken twice by one thread.

## Right

Take what you need, then let go:

```rust
let text = vt.lock().selected_text()?;
if let Some(text) = text {
    pty.write(text.as_bytes())?;
}
```

More than one step under the same lock gets a block, so the end is visible:

```rust
{
    let mut vt = vt.lock();
    vt.typed();
    vt.clear_selection()?;
}
input.send(bytes)?;
```

A function that needs the terminal only for its first lines takes the guard and calls `drop(vt)`, as `Mouse::encode` does.

Two locks are always taken in the same order.

## Check yourself

- [ ] Where is the guard dropped? Point at the line.
- [ ] Between lock and drop: is there a write, a read, a wait, a `send` on a full channel, or drawing?
- [ ] Does anything called in between lock the same again?
- [ ] Do two steps that must see the same state happen under one lock?
