# Say what the result is, not how to build it

You have just read the code, so steps come easily. But a builder follows steps even when they turn out wrong, and then the steps are done while the wish is not. Write what is true when it is done, as the user would see it. The builder reads the code too.

A limit that the result really has ("must not get slower with a full scrollback") belongs in the ticket. So does a fact you measured.

## Wrong

> Do: Add a field `dimmed` to the window struct, set it in the focus handler, and multiply the colours by it in the paint function.

## Right

> Do: A window that is not active shows its text fainter, and normal again as soon as you click it. How much fainter is a setting.

## Check yourself

- [ ] Could someone build it in another way than you have in mind, and still be right?
- [ ] Does "Do" name no functions, types or order of work?
