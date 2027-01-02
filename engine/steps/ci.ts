// Pushes the branch of the ticket, and looks once what CI says about its last commit.
import * as fs from "node:fs";
import * as path from "node:path";
import { answerOf, type Waiting } from "../../.pi/extensions/tickets/ci.ts";
import { command, logOfRun, runAgain, runOf, withOrigin } from "../../.pi/extensions/tickets/github.ts";
import { type Job, type Result, WAIT } from "../agreement.ts";
import { runScript } from "../script.ts";

/** Gives why GitHub does not have the commit, when it can not get it. */
async function push({ worktree, branch }: Job, commit: string): Promise<string | undefined> {
	const git = (...args: string[]) => command("git", args, worktree);
	const ref = `refs/heads/${branch}`;
	const [there] = (await git("ls-remote", "origin", ref)).split("\t");
	if (there === commit) return;
	// It also fails for a commit that was never fetched.
	const isOurs = !there || (await git("merge-base", "--is-ancestor", there, commit).then(() => true, () => false));
	if (!isOurs) return `GitHub has commits on ${branch} that the worktree does not have, up to ${there}.`;
	try {
		await withOrigin(() => git("push", "-q", "origin", `${commit}:${ref}`));
	} catch (error) {
		return `GitHub does not take the push of ${branch}.\n\n${(error as Error).message}`;
	}
}

/** Kept in the run folder, so for this try only: after the user let the ticket go on, broken CI runs once more. */
const ranAgainFile = (run: string) => path.join(run, "ran-again.json");

function waitingFor(run: string, branch: string, commit: string): Waiting {
	const file = ranAgainFile(run);
	const ranAgain: Waiting | undefined = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
	return ranAgain?.commit === commit ? ranAgain : { commit, branch };
}

async function ciSays(run: string, waiting: Waiting): Promise<Result> {
	const answer = await answerOf(waiting, { runOf, logOf: logOfRun });
	const wait = { outcome: WAIT, text: `Waiting for CI to test ${waiting.commit}.` };
	if (!answer) return wait;
	if (answer.kind === "green") return { outcome: "green", text: `CI is green for ${waiting.commit}.` };
	if (answer.kind === "red") return { outcome: "red", text: answer.mistakes };
	if (waiting.retried) return { outcome: "broken", text: `CI itself failed twice for ${waiting.commit}.` };
	await runAgain(answer.run);
	fs.writeFileSync(ranAgainFile(run), JSON.stringify({ ...waiting, used: answer.attempt, retried: true }));
	return wait;
}

await runScript(async (job, run) => {
	const commit = await command("git", ["rev-parse", job.branch], job.worktree);
	const refused = await push(job, commit);
	return refused ? { outcome: "refused", text: refused } : ciSays(run, waitingFor(run, job.branch, commit));
});
