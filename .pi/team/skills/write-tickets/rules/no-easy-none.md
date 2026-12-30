# None is a statement, not a way to be done

"None" says: I looked, and there is nothing. Written to get past a part, it hides a setting that gets fixed in the code, or a limit that the builder then crosses. Before you write None, ask the question of that part: what could someone expect that is not in it? What here could the user want different? Does the rest of the feature depend on how this feels? "Why", "Do", "Expected", "What goes wrong" and "Should happen" can never be None.

## Wrong

A ticket for a flash on the bell:

> Not included: None
>
> Settings: None

## Right

> Not included: A sound. That exists with `notifications.bell = "command"`.
>
> Settings: `[notifications]` `flash = true`, `flash_milliseconds = 150`

## Check yourself

- [ ] For every None: which question did you ask, and is the answer really nothing?
