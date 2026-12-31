# Fix the cause, not the place where it shows

A bug shows at the end of a chain, and the end is where you look. A check there makes this report go away. The wrong value is still made, and everything else that reads it gets it too.

Follow it back:

1. Make it happen, in a test or a run. What you have not seen, you guess about.
2. At the place where it shows, ask: was the value already wrong when it came in? Then go one step back.
3. Stop at the line that makes a right thing wrong. That is the cause.
4. Say why that line does it, and why the report follows from it. A gap in that story means you are not there yet: measure, do not fill it.
5. Write the test there, and see it fail before the fix.

## Wrong

> Bug: after making the window smaller, copying gives an empty line at the end.
>
> Fix in copy: `text.trim_end()`.

The empty line is still in the selection, and empty lines the user did select are now lost.

## Right

> A test: select two lines, resize, read the selection. It has three rows.
> The selection keeps row numbers from before the resize. The cause is in `resize`, not in `copy`.
> Fix there. Highlighting was wrong in the same way, and is right now too.

## Check yourself

- [ ] Did you see it happen before you changed anything?
- [ ] Can you say in one sentence why the changed line causes exactly this report?
- [ ] Who else reads the wrong value? Are they right now?
- [ ] Did the test fail before the fix, for the reason in the report?
