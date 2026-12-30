# Mock only what can not be done in another way

A mock answers what you think the real thing answers. The test then checks your idea, and stays green when the real thing does something else: that is exactly the break you wanted to notice. Here nearly everything can be real: `Vt`, the PTY, `sh`, git, files, a second process. What can not: GitHub, the screen and desktop (the test platform of gpui stands in), and waiting for minutes (pass the time as an argument).

A closure of `Session` that records what it gets is no mock of behaviour: it is where the window ends.

## Wrong

Making up what git does:

```ts
const git = async (...args: string[]) => (args[0] === "merge" ? "CONFLICT shared" : "");
assert.deepEqual(await putIn(git, "two"), ["shared"]);
```

It passes when the real `git merge` is called wrongly.

Making up what a program gets for a key:

```rust
press_key: Box::new(move |_| *bytes.borrow_mut() = b"\x1b".to_vec()),
```

## Right

A real repository, from `rules.test.ts`:

```ts
const { folder, repo, git, ticketBranch } = await repository(context);
const start = await startOfTicket(repo, inFeature);
await ticketBranch("one", start, "shared", "one\n");
await ticketBranch("two", start, "shared", "two\n");
// ...
assert.deepEqual(await putIn(tree, start, "two", "Put in two"), ["shared"]);
assert.equal(await git(tree, "status", "--porcelain"), "");
```

A real `Vt` and keyboard behind the closure, from `bytes_for` in `crates/window/src/tests.rs`:

```rust
press_key: Box::new({
    let bytes = bytes.clone();
    move |press| *bytes.borrow_mut() = keyboard.encode(&vt, &press).unwrap()
}),
```

## Check yourself

- [ ] For every stand-in: why can the real one not be used? "It is slower" or "the setup is work" is no reason.
- [ ] Is what you assert made by our code, not by your stand-in?
- [ ] Did you add a trait or a parameter to the code only to put a mock in? Take it out.
