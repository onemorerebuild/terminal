# terminal

**One place for your work, instead of ten tools tied together.**

![The terminal](docs/screenshot.png)

## Why

A terminal. tmux inside it. A plugin to restore your sessions, another one for the clipboard, a script that ties it to your editor, and a config file for each of them. Every part is fine on its own. Together they break, and always when you need them.

And every tool has its own way of doing things that you have to follow.

We are tired of that. So we build it once, as one whole: the parts know each other, and you decide how it behaves.

## Where this goes

Your work should not live inside a window. Close a terminal, and everything in it is gone. tmux solves that by putting a terminal inside your terminal. We think it belongs underneath.

```
              ┌── a window
   core ──────┼── scripts and agents
 always on    ├── another computer
              └── something that does not exist yet
```

One core keeps running and owns your work. Everything around it is a way to look at it, and can come and go.

1. **Now: a terminal of our own.** Fast, complete, and every choice is a setting. This is v0.1.0.
2. **Next: the core.** Splits, tabs and sessions that stay alive. tmux can go, without losing what it can do.
3. **Then: more than a terminal.** A core that owns your work does not have to stop at shells. What that becomes, we find out by building it.

We go step by step, and every step has to work before the next one starts.

## Try it

Linux with Wayland. You need [Nix](https://nixos.org/download) and [devenv](https://devenv.sh), they take care of the rest.

```sh
git clone https://github.com/AfterTheLastRebuild/terminal
cd terminal
devenv shell -- start
```

It is early. Expect things to change.

## Make it yours

Write down only what you want different, in `~/.config/terminal/config.toml`:

```toml
[font]
family = "JetBrains Mono"

[shortcuts]
search = ["ctrl-shift-f"]
```

[`config.toml`](config.toml) has every setting with its default. If something you see or feel is not in there, that is a bug.

## Under the hood

Rust, drawn on the GPU with [GPUI](https://github.com/zed-industries/gpui), with [libghostty-vt](https://github.com/ghostty-org/ghostty) as the terminal engine. The parts that run your shell know nothing about the window, so that they can move into the core.

[ARCHITECTURE.md](ARCHITECTURE.md) explains how it fits together, [WORKFLOW.md](WORKFLOW.md) how we build it.

[MIT](LICENSE)
