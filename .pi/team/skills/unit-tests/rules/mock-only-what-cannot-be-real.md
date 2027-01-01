# Mock only what can not be done in another way

A mock answers what you think the real thing answers. The test then checks your idea, and stays green when the real thing does something else: that is exactly the break you wanted to notice. Here nearly everything can be real: `Vt`, the PTY, `sh`, git, files, a second process. What can not: GitHub, the screen and desktop (the test platform of gpui stands in), and waiting for minutes (pass the time as an argument).

A closure of `Session` that records what it gets is no mock of behaviour: it is where the window ends.

## Wrong

Making up what git does:

```ts
const git = async (...args: string[]) => (args[0] === "merge" ? "CONFLICT shared" : "");
assert.deepEqual((await mergeWithDev(git, "two")).collided, ["shared"]);
```

It passes when the real `git merge` is called wrongly.

Making up what a program gets for a key:

```rust
press_key: Box::new(move |_| *bytes.borrow_mut() = b"\x1b".to_vec()),
```

## Right

A real repository, from `rules.test.ts`:

```ts
const { repo, git, ticketBranch } = await repository(context);
// ...
await ticketBranch("one", "main", "shared", "one\n");
await ticketBranch("two", "main", "shared", "two\n");
await git(repo, "update-ref", "refs/remotes/origin/dev", "one");
assert.deepEqual(await mergeWithDev(repo, "two", "Ticket 2: into dev"), { dev: await git(repo, "rev-parse", "one"), collided: ["shared"] });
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
