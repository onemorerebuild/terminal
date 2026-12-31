# Solve the warning, or say why not

A warning is a question about your code. `#[allow]` removes the question and keeps the problem, and it stays after the code changed.

## Wrong

```rust
#[allow(dead_code)]
fn old_title() {}

#[allow(clippy::too_many_arguments)]
fn draw(x: u16, y: u16, width: u16, height: u16, color: u32, bold: bool, dim: bool, blink: bool) {}
```

## Right

Do what the warning asks: remove what is not used, group the arguments in a struct. Clippy links a page for each warning that shows how.

Where the warning is wrong for this place, use `expect` with a reason, on the smallest item that needs it:

```rust
#[expect(dead_code, reason = "only read by the C library, through a pointer")]
```

`expect` warns when the warning is gone, so the line does not stay behind.

A leading `_` on a name, `let _ =` or `#[cfg(test)]` to hide unused code are also switching off.

## Check yourself

- [ ] Did you try to solve it?
- [ ] Is it `expect` and not `allow`, with a reason that is true?
- [ ] Is it on one item, and not on a module or the crate?
