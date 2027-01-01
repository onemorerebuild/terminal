# Settings

Your own file is `~/.config/terminal/config.toml`. Make it if it is not there. It only needs what is different: everything you leave out keeps its default. After a change, start the terminal again.

Each heading below is a part of the file. Write the part once, with your settings under it:

```toml
[font]
size = 14

[cursor]
shape = "bar"
```

- Text goes between quotes. Numbers, `true` and `false` do not.
- A color is written as `"#1e222a"`: `#` and six digits or letters from `a` to `f`.
- With a mistake in the file the terminal does not start. It says what is wrong, where you started it from.
- Started from the project folder with `devenv shell -- start`, the terminal reads `config.toml` in that folder instead of your own file.

## `[window]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `title` | The name of the window, as long as no program gives another one | Any text | `"terminal"` |
| `title_from_programs` | Show the name that a program gives | `true`, `false` | `true` |

## `[font]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `family` | The font | `"monospace"` (the one your system has chosen) or the name of an installed font | `"monospace"` |
| `size` | The size of the text, in pixels | A number larger than 0 | `18` |
| `underline_thickness` | How thick underlines and strike-through lines are, in pixels | A number larger than 0 | `1` |
| `faint` | How strong faint text is | From `0` (invisible) to `1` (as normal text) | `0.5` |
| `step` | How much one press of a key for larger or smaller text changes the size, in pixels | A number | `1` |
| `draw_boxes` | The terminal draws lines, blocks and the arrow shapes of status lines itself, so they connect | `true`, `false` (the font draws them) | `true` |
| `ligatures` | Draw characters such as `->` as one shape, if the font can | `true`, `false` | `true` |
| `ligature_under_cursor` | Keep such a shape whole when the cursor is on it | `true`, `false` (show the separate characters) | `false` |

## `[colors]`

`normal` and `bright` are the 16 colors that programs pick from. Each is a list of eight colors, in this order: black, red, green, yellow, blue, magenta, cyan, white.

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `foreground` | The text | A color | `"#d8dee9"` |
| `background` | Behind the text | A color | `"#1e222a"` |
| `normal` | The eight normal colors | Eight colors | `["#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0"]` |
| `bright` | The eight bright colors | Eight colors | `["#4c566a", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4"]` |
| `selection` | Behind selected text, and behind the first answer to the question about pasting | A color | `"#434c5e"` |
| `selection_text` | The selected text | A color | `"#eceff4"` |
| `match` | Behind what the search found | A color | `"#ebcb8b"` |
| `match_current` | Behind the match you are at | A color | `"#d08770"` |

## `[cursor]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `shape` | How the cursor looks. A program can change it | `"block"`, `"bar"`, `"underline"` | `"block"` |
| `color` | The color of the cursor. A program can change it | A color | `"#d8dee9"` |
| `inactive` | The cursor in a window that is not active | `"hollow"` (only its outline), `"same"`, `"hidden"` | `"hollow"` |
| `blink` | The cursor blinks. A program can switch this on and off | `true`, `false` | `true` |
| `blink_milliseconds` | How long the cursor is shown, and then hidden. 1000 is one second | A whole number, 1 or more | `500` |
| `thickness` | How thick the bar and the underline are, in pixels | A number larger than 0 | `2` |

## `[shell]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `program` | The program that runs in the terminal | The name or the full path of a program, without options | `"zsh"` |
| `term` | Tells programs what kind of terminal this is (`TERM`). Change it only if a program asks for it | A name your system knows | `"xterm-256color"` |
| `close_on_exit` | Close the window when that program ends | `true`, `false` (the window stays) | `true` |

## `[drawing]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `wait_milliseconds` | A program can ask to wait with drawing until its screen is complete. After this long the terminal draws anyway | A whole number, 0 or more (0: do not wait) | `1000` |

## `[scrollback]`

The history is the output that has left the screen.

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `lines` | How many lines of history are kept, at least. It can be some hundred lines more, and some thousand in a very narrow window. With `0` there is no history | A whole number, 0 or more | `10000` |
| `wheel_lines` | How many lines one notch of the wheel scrolls. A touchpad follows your fingers instead, and a program that uses the mouse decides for itself | A whole number from 0 to 65535 (0: the wheel does not scroll) | `3` |
| `bottom_on_typing` | Typing or pasting goes back to the newest line | `true`, `false` | `true` |
| `bottom_on_output` | New output goes back to the newest line | `true`, `false` | `false` |
| `wheel_as_arrows` | In a full-screen program that does not use the mouse, the wheel presses Up and Down, once for each line of `wheel_lines` | `true`, `false` | `true` |

## `[paste]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `confirm` | When to ask before you paste more than one line. A line with Enter at its end counts too | `"always"`, `"never"`, `"unsafe"` (only when the program could run the lines at once) | `"unsafe"` |
| `middle_click` | A middle click pastes the text you selected last | `true`, `false` | `true` |

## `[clipboard]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `programs_write` | Programs can copy text for you, also over `ssh` | `true`, `false` | `true` |
| `programs_read` | Programs can see what you copied. That can be a password | `true`, `false` | `false` |

## `[keyboard]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `ctrl_bracket_is_escape` | See [Keys and mouse](keys.md) | `true`, `false` | `false` |

## `[mouse]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `programs` | Programs that ask for the mouse get it | `true`, `false` (the mouse always selects and scrolls) | `true` |
| `select_modifier` | Hold this key to select in a program that has the mouse | `"shift"`, `"ctrl"`, `"alt"`, `"super"` | `"shift"` |
| `hide_while_typing` | Hide the mouse pointer while you type | `true`, `false` | `true` |

## `[links]`

A link is an address that starts with `http://` or `https://`, or text that a program has made a link.

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `modifier` | Hold this key to point at a link and click it | `"ctrl"`, `"alt"`, `"shift"`, `"super"`, `"none"` (no key: every click on a link opens it) | `"ctrl"` |
| `open_with` | The program that opens a link. It gets the address | The name or the full path of a program, without options | `"xdg-open"` |

## `[shortcuts]`

What each one does is in [Keys and mouse](keys.md).

A shortcut is a list of keys, and each of them works. `[]` turns it off. A key is written as `"ctrl-shift-c"`: first what you hold (`ctrl`, `alt`, `shift`, `super`), then the key:

- a small letter, a digit or a sign such as `,`
- `plus`, `minus`, `equal`, `numpad_plus`, `numpad_minus`
- `space`, `enter`, `backspace`, `tab`, `escape`, `insert`, `delete`
- `up`, `down`, `left`, `right`, `home`, `end`, `pageup`, `pagedown`
- `f1` to `f12`

`shift` only works with a letter or a key with a name, not with a digit or a sign (also not `plus`, `minus` or `equal`).

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `font_larger` | [Keys](keys.md#keys) | A list of keys | `["ctrl-plus", "ctrl-equal", "ctrl-numpad_plus"]` |
| `font_smaller` | [Keys](keys.md#keys) | A list of keys | `["ctrl-minus", "ctrl-numpad_minus"]` |
| `font_reset` | [Keys](keys.md#keys) | A list of keys | `["ctrl-0"]` |
| `page_up` | [Keys](keys.md#keys) | A list of keys | `["shift-pageup"]` |
| `page_down` | [Keys](keys.md#keys) | A list of keys | `["shift-pagedown"]` |
| `top` | [Keys](keys.md#keys) | A list of keys | `["shift-home"]` |
| `bottom` | [Keys](keys.md#keys) | A list of keys | `["shift-end"]` |
| `copy` | [Keys](keys.md#keys) | A list of keys | `["ctrl-shift-c"]` |
| `paste` | [Keys](keys.md#keys) | A list of keys | `["ctrl-shift-v"]` |
| `search` | [Keys](keys.md#keys) | A list of keys | `["ctrl-shift-f"]` |
| `search_previous` | [Keys](keys.md#keys) | A list of keys | `["enter"]` |
| `search_next` | [Keys](keys.md#keys) | A list of keys | `["shift-enter"]` |

## `[search]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `ignore_case` | Capital and small letters count as the same. Only from a to z: `É` and `é` stay different | `true`, `false` | `true` |
| `bottom_on_close` | Closing the search goes to the newest line | `true`, `false` (stay where you are) | `true` |

## `[notifications]`

The bell is a signal that a program can give, for example when it is done. A notification is a message that a program sends to your desktop.

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `bell` | What happens at the bell | `"attention"` (the window asks your desktop for attention), `"command"` (run `bell_command`), `"nothing"` | `"attention"` |
| `bell_command` | The command for `"command"`, for example one that plays a sound | A command, as you would type it in `sh` | `""` |
| `programs` | Show the notifications of programs | `true`, `false` | `true` |
| `when_active` | Also ring and notify when you are in the window | `true`, `false` | `false` |

## `[selection]`

| Setting | What it does | You can fill in | Default |
|---|---|---|---|
| `copy_on_select` | Selecting with the mouse also copies | `true`, `false` | `false` |
| `clear_on_typing` | Typing or pasting removes the selection | `true`, `false` | `true` |
| `word_separators` | The characters where a double click stops selecting a word. `\t` is a tab, `\"` a quote | Text with those characters | ``" \t'\"`\|:;,()[]{}<>"`` |
| `scroll_milliseconds` | While you select past the top or bottom, the time for each line it scrolls | A whole number, 1 or more | `50` |
