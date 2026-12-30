# Look how a number was measured

A number looks like proof. It is only as good as the way it was made: what was counted, for whom, over which time, and with what else running. Two honest counters can give two numbers because they count different things.

From this project (#135): one counter of GitHub said 1868 points were used, the other 4976. The first one was wrong for us.

So before you use a number, find out what it counts. When you can, check it by making it move: read it, do one thing, read it again.

## Wrong

> `tool usage` says 200 of 1000 are used, so there is room for 800 more.

## Right

> `tool usage` gave `200`, `tool usage --all` gave `950`. They disagree, so neither is believed yet.
> Did one request that costs 10, and read both again, three times: `tool usage` stayed at `200`, `tool usage --all` gave `960`, `970`, `980`.
> Answer: 980 of 1000 are used, counted by `tool usage --all`. `tool usage` does not count our requests.

## Check yourself

- [ ] Do you know what the number counts, and over which time?
- [ ] Was it measured in a case like ours?
- [ ] For your own measurement: did you run it more than once, and with something to compare with?
- [ ] Is the command that gave it next to it?
