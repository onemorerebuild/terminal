# Write it in the template

The templates give every ticket the same places, so a builder knows where to look. They are in `.pi/extensions/tickets/templates`: `.pi/extensions/tickets/templates/ticket.md` for a Task, `.pi/extensions/tickets/templates/bug.md` for a Bug, and `.pi/extensions/tickets/templates/feature.md` for a ticket with tickets under it. Read the one you fill in; the user can change them. `ticket_refine` takes one text for each part and refuses a wrong form. The form passing says nothing about the ticket being good.

"Settings" holds what the user can change, as it would be in `config.toml`: what a user sees or feels is a setting, never fixed in the code.

## Wrong

One block of free text in "Do", with the reason, the settings and the tests mixed in, and in "Why" the title again.

## Right

> Why: The user wrote: "I never notice that a long command is done".
>
> Do: When a program rings the bell in a window that is not active, ...
>
> Settings: `[notifications]` `flash = true` (new)
>
> Expected: - ...

## Check yourself

- [ ] Is each thing in its own part, and said once?
- [ ] Is every new setting named, with its default?
