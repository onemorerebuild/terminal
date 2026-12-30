# An argument says what it means

`resize(vt, true, false, true)` tells the reader nothing, and two of them swapped still compiles.

## Wrong

```rust
fn find(&mut self, find: Find, ignore_case: bool, bottom_on_close: bool) {}

vt.find(find, true, false);
```

## Right

Settings that belong together are a struct, with names at the call:

```rust
pub struct SearchSettings {
    pub ignore_case: bool,
    pub bottom_on_close: bool,
}

vt.find(find, &SearchSettings {
    ignore_case: true,
    bottom_on_close: false,
});
```

A choice between two ways is an enum:

```rust
// Wrong
fn copy(&self, to_primary: bool) {}
// Right
enum Target {
    Clipboard,
    Primary,
}
fn copy(&self, target: Target) {}
```

One `bool` that the name of the function explains is fine: `set_visible(false)`.

## Check yourself

- [ ] Read only the call. Do you know what each argument does?
- [ ] Are there two arguments of the same type next to each other that could be swapped?
- [ ] Does a `bool` choose between two different bodies? Then it is two functions, or an enum.
