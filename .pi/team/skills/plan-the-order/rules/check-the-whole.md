# Check the whole

Every wait can be right by itself while together nothing moves. Three questions, after all changes:

1. **Can something start right away?** At least one ticket has no open wait, nor does its feature. Several is better.
2. **Is there no circle?** Follow every chain to its end. A feature counts too: it makes all its tickets wait.
3. **Can every feature be finished as a whole?** A feature gets its pull request when its tickets are built. Look what each one waits for outside of it. Two features that wait for each other through different tickets are a circle, and neither can be finished.

What fails is solved by taking away a wait that was not needed, by moving a ticket to the feature where it belongs, or by asking the user.

## Wrong

> #962 (feature #960) waits for #971 (feature #970), and #972 (feature #970) waits for #961 (feature #960). No ticket waits for itself, so it is fine.

#960 needs #970 merged, and #970 needs #960 merged.

## Right

> Circle between #960 and #970. #972 only reads what #961 makes and belongs to the same result: it moves to #960 with `ticket_feature`. Now #960 needs #971 merged, and #970 needs nothing. #971 starts right away.

## Check yourself

- [ ] Can you name what starts now?
- [ ] Did you follow the chains through features, not only through tickets?
- [ ] Can each feature reach its pull request without waiting for one that waits for it?
