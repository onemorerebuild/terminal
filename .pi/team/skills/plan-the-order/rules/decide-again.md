# Decide again

An order is true for one moment. Meanwhile tickets are built, merged, added and changed, and the code changes with them. What was a wait is gone, what was apart now shares a function, a new bug goes before everything. So an order from earlier is not something to add to: start at step 1, with the list and the code of now.

## Wrong

> Yesterday's order stands. The new #991 goes at the end.

#991 is a real bug. And #990 was built since: it moved the drawing of the cursor to a new file, but #993 still waits for #992 because both changed the old one.

## Right

> Listed again, and looked at the code again: #990 moved the drawing of the cursor to a new file. Only #992 changes that one now, so it no longer collides with #993: wait removed. #991 is a bug, goes first.

## Check yourself

- [ ] Did you list the tickets again now, not from memory or an earlier message?
- [ ] Did you look at the code again for what was built since?
- [ ] Are waits and collisions that are gone taken away?
