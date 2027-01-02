// Makes the worktree and the branch of a ticket.
import * as fs from "node:fs";
import { MAIN } from "../../.pi/extensions/tickets/branches.ts";
import { fetchOrigin, git } from "../../.pi/extensions/tickets/github.ts";
import { runScript } from "../script.ts";

await runScript(async ({ worktree, branch }) => {
	// One that is there stays as it is, with the work that is in it.
	if (!fs.existsSync(worktree)) {
		await fetchOrigin();
		await git("worktree", "add", "-q", worktree, "-b", branch, MAIN);
	}
	return { outcome: "ready", text: `The worktree is ready, on branch ${branch}.` };
});
