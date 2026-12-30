# Nothing found is a good result

A review that ends empty feels like a review that was not done. So something is picked up: a check for what can not happen, a wish for one more test, a "might". Each one costs a round, and the builder adds code that nobody needed. The next real finding is believed less.

Report only what you can show: a test that fails, input that goes wrong, a line of the ticket that is missing. When you can not show it, leave it out, or say plainly that you are not sure. What you tried and what held is the proof of an empty review.

## Wrong

> The code is fine. Two suggestions: handle the case that the list is null, and consider a test with a thousand tickets.

The type does not allow null, and the ticket asks nothing about a thousand.

## Right

> Nothing found. Tried: each line of "Expected" with the tests, a list with no ticket, two windows at once, and the new test fails without the change.

## Check yourself

- [ ] For each finding: what did you see go wrong, or which line of the ticket is missing?
- [ ] Can the input really get there? Did you follow it from where it comes in?
- [ ] Would you report this if you had already found three other things?
- [ ] Did you write "might", "could" or "consider"? Try it, or drop it.
