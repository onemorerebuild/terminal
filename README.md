# terminal

**One place for my work, instead of ten tools tied together.**

![The terminal](docs/screenshot.png)

## Why?

Because I am done with tying things together.

My setup was a terminal with tmux inside it. Around that came plugins, scripts and workarounds, such as one that moves the status line of my editor into tmux. Each of them has its own config file, its own keys and its own idea of how I should work. Each of them is fine. It is the space between them where things break.

A real example: closing my editor took a full second, every time. The editor was not slow. A status line plugin saw a variable that tmux had left behind, believed it was running inside tmux, and waited for an answer that never came. Three good tools, one second of nothing, and no clue where it came from.

That is what a pile of loose parts does. Nobody is wrong, and it still does not work. And when I want something different, I first have to learn how that one tool wants it to be done.

So I am building it as one thing. The parts know each other, and I decide how it behaves.

## What it is now

A complete terminal for Linux, written from scratch around a proven engine.

- **It is fast.** Everything is drawn on the GPU. A full screen takes about 4 milliseconds on my machine.
- **It draws what programs mean.** True color, ligatures, emoji, curly underlines in their own color, and table lines that connect without gaps. A program that redraws its screen does not flicker.
- **It works with the mouse and without it.** Select, copy, paste, scroll back, search and open links. Programs such as `nvim` and `tmux` get the mouse when they ask for it.
- **It fits in the desktop.** Notifications when something is done, a title that follows the program, and a clipboard that also works over `ssh`.
- **It asks before it does something stupid.** Pasting several lines into a program that would run them at once gives a question first.

## Everything is a setting

This is the rule I care about most. If I can see it or feel it, I can change it: the font and the colors, but also how long a cursor blinks, how far one notch of the wheel scrolls, whether typing jumps back to the bottom, and which programs may touch the clipboard.

Only what is different has to be written down, in `~/.config/terminal/config.toml`:

```toml
[font]
family = "JetBrains Mono"
size = 14

[cursor]
shape = "bar"
blink = false

[scrollback]
wheel_lines = 5
```

The rest keeps its default. [`config.toml`](config.toml) shows every setting there is. [Settings](docs/settings.md) tells what each one does. [Keys and mouse](docs/keys.md) lists what you can press and click. A typing mistake is not ignored: the terminal says what is wrong, and on which line.

## Where it is going

A window is a bad place to keep work. Close it, and everything inside is gone. tmux solves that by running a terminal inside the terminal. That works, but it also means that everything passes through two of them, and that they have to agree on colors, keys, the mouse and the clipboard.

I want to turn that around. The work belongs in a core underneath, and a window only looks at it.

```
              ┌── a window
   core ──────┼── scripts and agents
 always on    ├── another computer
              └── something that does not exist yet
```

1. **The terminal.** Done, this is v0.1.0.
2. **The core.** It keeps running when the window closes. Splits, tabs and sessions live there. When it can do everything I use tmux for, tmux can go.
3. **More than a terminal.** A core that looks after my work does not have to stop at shells. I do not know yet what that becomes, and that is the fun part.

I started this for myself. In the end I hope it is useful for everyone who recognizes the first part of this page.

## Try it

It runs on Linux with Wayland. [Nix](https://nixos.org/download) and [devenv](https://devenv.sh) take care of everything it needs:

```sh
git clone https://github.com/onemorerebuild/terminal
cd terminal
devenv shell -- start
```

The first time it builds everything, so that takes a few minutes. After that it starts right away. Started like this, it reads [`config.toml`](config.toml) in this folder, and not the one in your home folder.

It is young. Things will change, and some of them will break.

## Built with

[Rust](https://rust-lang.org), [GPUI](https://github.com/zed-industries/gpui) for the window, and [libghostty-vt](https://github.com/ghostty-org/ghostty), the engine of Ghostty, for everything a terminal has to understand.
