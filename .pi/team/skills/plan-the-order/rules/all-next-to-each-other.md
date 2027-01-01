# All next to each other

You are asked about three new tickets, and you order those three. But a collision or a wait is between two tickets, and the other one is often old: approved last week, or being built now. What you do not put next to it, you can not find.

So list every ticket that is not done, in every column, with its feature.

## Wrong

> New: #901, #902, #903. #902 waits for #901, #903 can start.

#903 changes `crates/window/src/lib.rs` in the same place as #850, which is being built.

## Right

> | Ticket | Column | Feature | Waits for |
> |---|---|---|---|
> | #850 Scrollbar | Building | #840 | |
> | #871 Padding | Approved | #840 | |
> | #901 Search counts matches | Refined | | |
> | #902 Search remembers the last word | Refined | | #901 |
> | #903 Thinner border | Refined | | |
>
> 3 new, 2 older, 0 in Ideas and Backlog. #903 is now next to #850, so step 4 can find the collision.

## Check yourself

- [ ] Did you ask for Ideas and Backlog by status, not only run `ticket_list`?
- [ ] Is what is in Next, Refined, Approved, Building, Checking, Review and Stopped in your list?
- [ ] Does every ticket have its feature next to it, or "none"?
