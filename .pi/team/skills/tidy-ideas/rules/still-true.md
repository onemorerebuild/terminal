# Look whether it is still true

A ticket tells how things were on the day it was written. Since then it may be built by another ticket, or gone because the code changed. Look in the code of today and in `git log`, and try it when you can. A title that matches a commit is not proof: the commit can do half of it.

When you can not tell, for example because it needs the real board, it stays, and you say what you could not check.

## Wrong

#14 asks for a setting for the cursor blink. `git log` has "Ticket 40: the cursor blinks", so #14 goes away.

## Right

#40 made the cursor blink, `config.toml` has no setting for it. #14 stays: "Blinking is built (#40). Still missing: a setting to turn it off."

## Check yourself

- [ ] For each "built" or "solved": did you see it in the code or try it, and can you name where?
- [ ] Is every part of the ticket built, not only the part in its title?
- [ ] Is what you could not check still there?
