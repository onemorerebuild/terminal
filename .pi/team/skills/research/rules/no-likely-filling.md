# Do not fill a gap with what is likely

When part of the answer is missing, you can almost always say what it probably is. It fits so well with the rest that nobody sees where the proof stopped, you included. "Probably", "should", "typically" and "by design" often mark such a place.

Leave the gap open. **Not found** is an answer: it tells the reader to ask, to measure or to decide, and a filled gap tells them there is nothing left to do. A reason why someone chose something is only found when it is written down or they said it. The code shows what was chosen, not why.

## Wrong

> Question: why is the limit 3?
> "Probably to keep the load on the machine low."

## Right

> **Answer:** Not found. The limit is 3 (`config.json:3`). `git log -S` on that line gives one commit without a reason, and `rg -i limit docs/` gives nothing about it.

## Check yourself

- [ ] Is there a "probably", "should" or "likely" without "Guess" in front?
- [ ] Is each "why" written somewhere that you quote?
- [ ] When you did not find it: does the answer start with "Not found", with where you looked?
- [ ] Is a part that is found kept apart from a part that is not?
