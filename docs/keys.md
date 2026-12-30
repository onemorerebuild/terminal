# Keys and mouse

To change one, write it in `~/.config/terminal/config.toml` and start the terminal again. `shortcuts.copy` means `copy` under `[shortcuts]`, and a key is a list: `copy = ["ctrl-shift-c"]`.

## Keys

| Key | What it does | Setting |
|---|---|---|
| Ctrl + `+` or `=`, also `+` on the number pad | Larger text | `shortcuts.font_larger`, `font.step` |
| Ctrl + `-`, also on the number pad | Smaller text | `shortcuts.font_smaller`, `font.step` |
| Ctrl + 0 | Text back to its size | `shortcuts.font_reset`, `font.size` |
| Shift + Page Up / Page Down | One screen back / forward in the history | `shortcuts.page_up`, `shortcuts.page_down` |
| Shift + Home / End | To the oldest / newest line | `shortcuts.top`, `shortcuts.bottom` |
| Ctrl + Shift + C | Copy the selected text | `shortcuts.copy` |
| Ctrl + Shift + V | Paste | `shortcuts.paste` |
| Ctrl + Shift + F | Search; then type what to look for, Backspace erases | `shortcuts.search`, `search.ignore_case` |
| Enter, while searching | Go to an older match | `shortcuts.search_previous` |
| Shift + Enter, while searching | Go to a newer match | `shortcuts.search_next` |
| Escape, while searching | Close the search and go to the newest line | `search.bottom_on_close` |
| Enter / Escape, at the question about pasting | Paste / cancel | `paste.confirm` (when it asks) |
| Ctrl + `[` | The same as Escape everywhere; when off, a key of its own for programs | `keyboard.ctrl_bracket_is_escape` (off) |
| Any other key, when not searching | Goes to the program; typing removes the selection and goes to the newest line | `selection.clear_on_typing`, `scrollback.bottom_on_typing` |

## Mouse

| Mouse | What it does | Setting |
|---|---|---|
| Drag with the left button | Select; past the top or bottom it scrolls along | `selection.scroll_milliseconds`, `selection.copy_on_select` (also copy) |
| Double click / triple click | Select a word / a line | `selection.word_separators` |
| Click | Remove the selection | |
| Middle click | Paste the text you selected last | `paste.middle_click` |
| Wheel | Scroll through the history | `scrollback.wheel_lines` |
| Wheel in a full-screen program that does not use the mouse | Press Up / Down for you | `scrollback.wheel_as_arrows` |
| Ctrl + point at a link | Underline it | `links.modifier` |
| Ctrl + click a link | Open it | `links.modifier`, `links.open_with` |
| Click, drag and wheel in a program that uses the mouse | Go to that program, the right button too | `mouse.programs` |
| Shift + drag, click or middle click in such a program | Select and paste as above | `mouse.select_modifier` |
| Click an answer to the question about pasting | Give that answer | |
| Typing | Hides the mouse pointer | `mouse.hide_while_typing` |
