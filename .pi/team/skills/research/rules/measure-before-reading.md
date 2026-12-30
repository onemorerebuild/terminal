# Measure, then the source, then others

What others wrote was true for their version, their machine and their question. The source says what the code should do. Running it says what it does here. You tend to do it the other way around, because a page that explains is the quickest thing to find.

1. **What we have:** `git log`, the tickets, the code. It may have been answered or decided already.
2. **Measure:** run it, when that is possible. A few lines of code in `/tmp` often do.
3. **The source:** the code or the specification itself, of the version we use.
4. **Others:** documentation, issues, blogs, answers. They tell you where to look.

When you stop above measuring, say why it could not be done.

## Wrong

> Question: does our version of the tool follow symlinks by default?
> "Yes, according to this blog post."

## Right

> Yes, measured with our version:
> `tool --version` gave `2.1.0`.
> `mkdir -p /tmp/t/real && touch /tmp/t/real/f && ln -s real /tmp/t/link && tool /tmp/t/link` gave `f`.

## Check yourself

- [ ] Did you look in the log, the tickets and the code first?
- [ ] Could it be measured? Then is it measured?
- [ ] Is what you read about the version we use?
- [ ] For what you only have from others: does the answer say so?
