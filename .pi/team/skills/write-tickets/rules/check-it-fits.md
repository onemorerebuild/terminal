# Check that it fits

A wish can already be true, be impossible with how the code is, or go against something decided earlier. A builder who finds that out stops, or worse, builds it anyway and breaks the other thing. So before writing, look at three places:

- **The code as it is now.** Read the crate it touches, `ARCHITECTURE.md` and `config.toml`. A setting or a shortcut you want may exist already, or be taken.
- **What was decided before.** `PLAN.md`, the "Choices" of features, and tickets that are refined or built.
- **The other tickets.** Two that change the same behaviour need one answer, or an order.

What does not fit is a question for the user, with what it runs into.

## Wrong

> Do: Ctrl + Shift + F makes the window full screen.

That key already opens the search.

## Right

> Do: A key makes the window full screen, and back. It is a setting under `[shortcuts]`.
>
> **Question for you:** Ctrl + Shift + F opens the search. Should full screen be F11 (my proposal), or move the search?

## Check yourself

- [ ] Did you look in the code and `config.toml`, instead of assuming how it works now?
- [ ] Does it go against no earlier choice, or is that said and asked?
- [ ] Is every key, name and setting you use still free?
