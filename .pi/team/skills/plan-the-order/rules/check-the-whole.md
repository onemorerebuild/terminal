# Check the whole

Every wait can be right by itself while together nothing moves. Two questions, after all changes:

1. **Can something start right away?** At least one ticket has no open wait, nor does its feature. Several is better.
2. **Is there no circle?** Follow every chain to its end. A feature counts too: what it waits for, all its tickets wait for, and who waits for it waits for all its tickets.

What fails is solved by taking away a wait that was not needed, by moving a ticket to the feature where it belongs, or by asking the user.

## Wrong

> #962 (feature #960) waits for feature #970, and #972 (feature #970) waits for #962. No ticket names itself, so it is fine.

#970 is only in `dev` when #972 is, and #972 waits for #962.

## Right

> Circle between #962 and #972. #962 only uses what #971 (feature #970) makes: it waits for #971 and not for the whole feature. #971 starts right away, then #962, then #972.

## Check yourself

- [ ] Can you name what starts now?
- [ ] Did you follow the chains through features, not only through tickets?
