// Looks at the commits of the builder.
import { MAIN, wrongWork } from "../../.pi/extensions/tickets/branches.ts";
import { project } from "../../.pi/extensions/tickets/github.ts";
import { runScript } from "../script.ts";

await runScript(async ({ worktree }) => {
	const wrong = await wrongWork(worktree, MAIN, project.email);
	return wrong.length ? { outcome: "wrong", text: wrong.join("\n") } : { outcome: "right", text: "The commits are right." };
});
