# `as` does not tell when the number does not fit

`as` always gives a number. A too large integer is cut off, a negative one becomes large, a fraction is dropped.

## Wrong

```rust
let rows = count as u16; // count = 65536 gives 0
```

## Right

A conversion that always fits:

```rust
let width = u32::from(columns);
```

One that may not fit says what happens then:

```rust
let rows = u16::try_from(count).unwrap_or(u16::MAX);
```

From a float there is no `From`. `as` stops at the ends of the type, and `NaN` becomes 0. Set the limits you mean before it:

```rust
let row = (position / height).clamp(0., f32::from(rows.saturating_sub(1))) as u16;
```

## Check yourself

- [ ] Can `From` do it? Then no `as`.
- [ ] If not: what is the largest and the smallest value that can arrive here?
