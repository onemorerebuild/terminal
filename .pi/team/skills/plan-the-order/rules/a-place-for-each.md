# Give each new ticket its place

A feature is what the user tries as a whole. Tickets belong together when you can only try them as one, or when they reach one goal together. The same subject is not enough: what can be tried and is of use on its own stays alone.

Every ticket that your task names as new in Refined gets its place, and you choose it, also when the refiner gave it one already:

- under a feature that exists: `ticket_feature`,
- under a new one, when tickets belong together and no feature holds them: `ticket_new_feature`, with what the whole is for,
- or alone.

A ticket that is being built does not move. A feature has no feature above it.

## Wrong

> #901 "Search counts matches" and #902 "Search colors in the settings": both are about search, so I made the feature "Search".

Each one is tried and used without the other.

## Right

> - #901: alone. It is tried on its own, #902 only shares the subject.
> - #903 "A key opens a second tab" and #904 "A click closes a tab": new feature #905, you can only try tabs with both.
> - #906: under #850 (scrollbar), it is a part of what the user tries there.

## Check yourself

- [ ] Does every new ticket have its place in your list, with why?
- [ ] For every group: can you say what the user can only try, or only reaches, with all of it?
