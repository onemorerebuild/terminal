# A function does one thing

The easy place for a new line is inside the function that already has everything at hand. After ten tickets it starts the threads, connects the keys and knows about the clipboard. Nobody can change or test one part of it. Our `start_session` got there this way.

## Wrong

A new callback, written where all the others are:

```rust
fn start_session(settings: &Settings, size: GridSize) -> Session {
    // palette, theme, scrollback, pty, three threads, then:
    Session {
        press_key: Box::new({
            let (vt, input) = (vt.clone(), input.clone());
            move |press| {
                // twelve lines about keys
            }
        }),
        // and fifteen more like it
    }
}
```

## Right

Each part is a function with a name. It takes only what it uses, so its arguments tell what it can touch:

```rust
fn start_session(settings: &Settings, size: GridSize) -> Session {
    let vt = new_vt(settings, size);
    let shell = start_shell(settings, size);
    let input = start_threads(&shell, &vt);
    connect(settings, vt, input)
}

fn theme(settings: &Settings) -> Theme {}

fn press_key(vt: SharedVt, input: Sender<Vec<u8>>) -> impl FnMut(KeyPress) {}
```

Split by what it does, not by line count. `start_session_part_two` with nine arguments is the same function in two places. Many arguments that travel together are a struct.

A long `match` or struct that only maps one value to another is one thing. Give it its own function and leave it whole.

## Check yourself

- [ ] Can you say what the function does in one sentence without "and"?
- [ ] Is what you added something else than what was there? Then it is its own function.
- [ ] Does each new function take only what it uses?
- [ ] Can the part with a decision in it be tested without a window or a shell?
