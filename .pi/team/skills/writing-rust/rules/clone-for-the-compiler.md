# A clone has a reason

The borrow checker refuses, `clone()` makes it pass. The copy costs time where it runs for every frame or key, and worse: there are now two values, and a change to one is not seen in the other.

The error says who owns what. Answer that first.

## Wrong

```rust
for name in self.names.clone() {
    self.add(&name);
}

fn width(cells: Vec<Cell>) -> usize {
    cells.len()
}
let width = width(row.cells.clone());
```

## Right

Borrow only the part that is needed:

```rust
for name in &self.names {
    add(&mut self.shown, name);
}
```

Ask for a borrow when you only look:

```rust
fn width(cells: &[Cell]) -> usize {
    cells.len()
}
let width = width(&row.cells);
```

Move when the old place does not need it anymore: give the value itself, or take it out with `std::mem::take` or `Option::take`.

A clone is right when two owners really live on: a handle for a thread or a closure that stays (`SharedVt`, `Arc`, a `Sender`), or a value that one of them changes while the other keeps the old one.

## Check yourself

- [ ] Who uses the value after this line? Nobody: move it.
- [ ] Does the function only read it? Then it takes `&T`, `&str` or `&[T]`.
- [ ] Is it a handle, or a copy of the data? A copy of data needs a reason you can say.
- [ ] Does it run for every frame, key or chunk of output?
