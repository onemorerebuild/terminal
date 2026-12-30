# Do not take the first way that comes up

The first way is the one that looks most like something you have seen before. It starts where you happened to be reading, and it puts the change there. Once you have it, you only look for what makes it work, not for what is better.

So before the first edit, write down a second way that would also work. Not a bad one to knock over: one somebody could choose. Good places to find it: another layer (`vt` knows the terminal state, `window` draws and takes input, `terminal` connects them), doing it at the moment the data changes and not every time it is read, or removing something instead of adding.

Then choose on things you can check: it stands where the knowledge already is, it keeps the rules of `ARCHITECTURE.md`, it can be tested, it changes less. When the two differ in what the user sees, you do not choose.

## Wrong

> Ticket: the window title shows the size while it is resized.
>
> The title is set in the draw function, so the size is added there, on every frame.

## Right

> Way 1: in the draw function, compare the size on every frame.
> Way 2: where the resize already arrives and `vt` and `pty` are told the new size.
> Way 2: it runs only when something changed, and needs no remembered old size.

## Check yourself

- [ ] Can you name a second way that somebody could choose?
- [ ] Is the reason for your choice about the code, not "it came first"?
- [ ] Does the chosen way keep `ARCHITECTURE.md`: who uses whom, who holds which lock?
