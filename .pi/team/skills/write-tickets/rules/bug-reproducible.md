# A bug is something you can make happen

A builder who cannot make the bug happen repairs what he thinks it is. So a bug says: the steps, what happens, what should happen, and how it was measured. Do not write a cause as a fact when you only read the code; say "only read in the code". When you do not know the steps, that is a question to the user or research, and the ticket is not ready.

## Wrong

> What goes wrong: Scrolling is broken. Probably the scrollback buffer.

## Right

> What goes wrong: While you read back, new output pulls you to the bottom.
>
> Steps:
> 1. Run `sleep 3; seq 100`.
> 2. Scroll up before the numbers come.
>
> Should happen: You stay at the lines you were reading.
>
> Measured: Tried on an invisible screen: after the numbers, the last line was 100.

(An example of the form, not a known bug.)

## Check yourself

- [ ] Can someone who knows nothing follow the steps and see it?
- [ ] Are what happens and what should happen two different sentences?
- [ ] Is every cause marked as measured or only read?
