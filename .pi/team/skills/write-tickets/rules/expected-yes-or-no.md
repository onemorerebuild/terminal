# Every line of Expected is yes or no

"Expected" is how the builder knows it is done and how the reviewer judges it. A line with "correct", "nice", "fast" or "works well" lets everyone say yes. Each line names what you do and what you then see, and can be a unit test, a trial or something the user tries. Include the cases that are easy to forget: the setting turned off, the edge, what must stay as it was. For a bug, one test fails before it is solved.

## Wrong

> - Resizing works well.
> - The size is shown nicely.
> - There are no performance problems.

## Right

> - While the window is dragged larger, the size in columns and rows shows, such as 100 × 30.
> - 1 second after the last change it is gone.
> - With the setting off, nothing shows while resizing.
> - Text that was on the screen is still there afterwards.

## Check yourself

- [ ] Can two people disagree on whether a line is met? Then rewrite it.
- [ ] Is there a line for the setting turned off, and for what must not change?
- [ ] Is each line about this ticket only?
