# Choose the order

The waits and collisions say what can not go together. Among what is left, this order:

1. **Real bugs** are not skipped, they do not wait for a release. Real is: someone sees something go wrong.
2. **What brings the next milestone,** and so the release, closer. In there, what frees the most other work goes first. The next milestone is the first one that is open on GitHub.
3. **The rest.**

A bug or a milestone ticket takes what it waits for with it: that goes up too.

The order is for the board, where the user drags it. It is not a wait: `waits_for` stays for real waits and collisions.

## Wrong

> First the new theme, the user talked about it most. The crash on resize after the release.

A crash is a real bug and goes first. And what the user talked about is not the milestone.

## Right

> Next milestone: "First release".
> 1. #951 crash on resize (bug)
> 2. #953 settings are read again while running (milestone, frees #954, #955 and #956)
> 3. #952 an icon (milestone, frees nothing)
> 4. #957 a new theme (the rest)

## Check yourself

- [ ] Is every real bug above all the rest, also when it is small?
- [ ] Did you read which milestone is open now, and what it is for?
- [ ] Inside the milestone, did you count what each one frees?
- [ ] Did you add no wait for the sake of the order?
