# No trait or generic for one use

A trait with one implementation, or a `<T>` with one `T`, is made for a need that is not there. The reader has to find out what really runs, and the next change has to fit a shape that was guessed. We have no traits of our own.

## Wrong

```rust
trait Writer {
    fn write(&self, bytes: &[u8]) -> io::Result<()>;
}

impl Writer for Pty {
    fn write(&self, bytes: &[u8]) -> io::Result<()> {
        Pty::write(self, bytes)
    }
}

fn write_input<W: Writer>(writer: &W, input: &Receiver<Vec<u8>>) {}
```

## Right

```rust
fn write_input(pty: &Pty, input: &Receiver<Vec<u8>>) {}
```

The same goes for a builder for a struct that is made in one place, a `Box<dyn ..>` where one type goes in, and a module or crate for one function.

It is right when there are two uses now: two types in the code, or a test that needs its own. `Session` holds closures because `window` must not know `pty`, and its tests give their own.

## Check yourself

- [ ] Can you point at the second implementation, or the second type, in the code?
- [ ] "We may need it later" is no. It is easy to add then.
- [ ] Does a trait of a crate already say it, such as `From`, `Display` or `Iterator`? Use that one.
