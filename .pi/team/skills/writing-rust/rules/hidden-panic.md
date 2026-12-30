# Panics that do not say unwrap

Indexing, slicing and subtracting panic as well, and no one sees it while reading. The numbers often come from outside: from a program in the terminal, from the mouse, from a window that is one cell wide.

## Wrong

```rust
let cell = row[column];
let start = &title[..20];
let last = grid.columns - 1;
```

`column` can be past the end. Byte 20 can be in the middle of a character. With 0 columns the subtraction panics in a debug build, and gives 65535 in a release build.

## Right

```rust
let Some(&cell) = row.get(column) else {
    return;
};
let start: String = title.chars().take(20).collect();
let last = grid.columns.saturating_sub(1);
```

`saturating_sub` is right when 0 is a good answer. When it is not, use `checked_sub` and handle `None`.

Going through the items needs no index at all:

```rust
for (column, cell) in row.iter().enumerate() {}
```

## Check yourself

- [ ] For every `[..]`: where does the number come from, and what makes it fit?
- [ ] Is a `str` cut only at a place that `find` or `char_indices` gave?
- [ ] For every `-`, `/` and `%`: what happens with 0?
- [ ] Is there a test with an empty input and with the last position?
