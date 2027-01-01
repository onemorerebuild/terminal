# Say who else uses what you change

A part that changes is often counted on by another one. The builder changes what the ticket names, its tests are green, and the other one stands still without a message. So "Changes" says for each part what else uses it. Search for its name in the code, do not guess. When nothing else uses it, say that. What has to keep working is a line in "Expected".

Keep it to one line for each part, and start the line with the part that changes: the planner reads the files there.

Easily missed:

- Settings: `config.toml`, `docs/settings.md` and the code that reads them.
- The files of CI, in `.github/workflows`, and whatever waits for what they run.
- The texts in `.pi/team`: profiles and skills name tools, files and parts.
- Other tickets that are being built (`ticket_list`).

## Wrong

A ticket that takes the part "Measured" out of a bug:

> Changes:
> - `.pi/extensions/tickets/templates/bug.md`

The tool also makes bugs out of what a review found, and fills "Measured" by its name.

## Right

> Changes:
> - `.pi/extensions/tickets/templates/bug.md`: `ticketOfFinding` in `rules.ts` fills its parts by name, and `rules.test.ts` does too.
>
> Expected:
> - A finding of a review still becomes a bug.

and for a part that stands alone:

> Changes:
> - `LICENSE`: nothing else uses it.

## Check yourself

- [ ] Did you search for every part in "Changes", also in CI, the settings, `.pi/team` and the tickets being built?
- [ ] Does each line say what uses it, or that nothing does?
- [ ] Is what has to keep working a line in "Expected"?
