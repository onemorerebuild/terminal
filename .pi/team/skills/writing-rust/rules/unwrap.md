# Where it can go wrong, say what happens then

`unwrap` and `expect` say "this cannot fail". When it can, the thread panics with a message for a programmer. In a callback of the window that takes the whole terminal down, with everything running in it. In the reader thread it leaves a window that shows nothing new.

So the question is not how to write it shorter, but who can do something with the error.

| The error comes | Then |
|---|---|
| While starting, and nothing works without it | Stop with a message that says what and why |
| In a function that returns a `Result` | Pass it on with `?` |
| In a callback or a loop that must go on | Report it, and skip this one time |
| Never, because the lines around it make sure | Write it so that the types show it |

## Wrong

```rust
let usual = env::home_dir().unwrap().join(".config/terminal/config.toml");

move |size| {
    vt.lock().resize(size.rows, size.columns).unwrap();
    pty.resize(pty_size(size)).unwrap();
}
```

Without a home folder the user sees a panic. One failed resize closes the terminal.

## Right

While starting:

```rust
let Some(home) = env::home_dir() else {
    stop_with("no home folder: set HOME");
};
```

In a callback that must go on:

```rust
fn resize(vt: &SharedVt, pty: &Pty, size: GridSize) -> Result<(), String> {
    vt.lock()
        .resize(size.rows, size.columns)
        .map_err(|error| format!("resize the grid: {error}"))?;
    pty.resize(pty_size(size))
        .map_err(|error| format!("resize the pty: {error}"))
}

move |size| {
    if let Err(error) = resize(&vt, &pty, size) {
        eprintln!("{error}");
    }
}
```

When it cannot fail, let the type say so:

```rust
// Wrong
if parts.len() > 0 {
    let key = parts.pop().unwrap();
}
// Right
if let Some(key) = parts.pop() {}
```

In a test, `unwrap` is right: a panic is how a test fails.

## Check yourself

- [ ] For every error: can the user or the system cause it? Then there is no panic.
- [ ] Does the message say what was being done, and not only the error?
- [ ] After the error, is the program still in a state that makes sense?
- [ ] Did you copy an `unwrap` from the lines next to yours? Old code is not the example.
