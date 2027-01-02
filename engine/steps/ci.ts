// Pushes the branch of the ticket, and looks once what CI says about its last commit.
import * as fs from "node:fs";
import * as path from "node:path";
import { answerOf, type Waiting } from "../../.pi/extensions/tickets/ci.ts";
import { command, logOfRun, runAgain, runOf, withOrigin } from "../../.pi/extensions/tickets/github.ts";
import { type Job, jobFile, type Result, resultFile, WAIT } from "../agreement.ts";

const [run] = process.argv.slice(2);
const job: Job = JSON.parse(fs.readFileSync(jobFile(run), "utf8"));
const git = (...args: string[]) => command("git", args, job.worktree);

/** Gives why GitHub does not have the commit, when it can not get it. */
async function push(commit: string): Promise<string | undefined> {
	const ref = `refs/heads/${job.branch}`;
	const [there] = (await git("ls-remote", "origin", ref)).split("\t");
	if (there === commit) return;
	// It also fails for a commit that was never fetched.
	const isOurs = !there || (await git("merge-base", "--is-ancestor", there, commit).then(() => true, () => false));
	if (!isOurs) return `GitHub has commits on ${job.branch} that the worktree does not have, up to ${there}.`;
	try {
		await withOrigin(() => git("push", "-q", "origin", `${commit}:${ref}`));
	} catch (error) {
		return `GitHub does not take the push of ${job.branch}.\n\n${(error as Error).message}`;
	}
}

/** Kept for this try only: after the user let the ticket go on, CI that was broken runs once more. */
const ranAgainFile = path.join(run, "ran-again.json");

function waitingFor(commit: string): Waiting {
	const ranAgain: Waiting | undefined = fs.existsSync(ranAgainFile) ? JSON.parse(fs.readFileSync(ranAgainFile, "utf8")) : undefined;
	return ranAgain?.commit === commit ? ranAgain : { commit, branch: job.branch };
}

async function ciSays(waiting: Waiting): Promise<Result> {
	const answer = await answerOf(waiting, { runOf, logOf: logOfRun });
	const wait = { outcome: WAIT, text: `Waiting for CI to test ${waiting.commit}.` };
	if (!answer) return wait;
	if (answer.kind === "green") return { outcome: "green", text: `CI is green for ${waiting.commit}.` };
	if (answer.kind === "red") return { outcome: "red", text: answer.mistakes };
	if (waiting.retried) return { outcome: "broken", text: `CI itself failed twice for ${waiting.commit}.` };
	await runAgain(answer.run);
	fs.writeFileSync(ranAgainFile, JSON.stringify({ ...waiting, used: answer.attempt, retried: true }));
	return wait;
}

async function look(): Promise<Result> {
	const commit = await git("rev-parse", job.branch);
	const refused = await push(commit);
	return refused ? { outcome: "refused", text: refused } : ciSays(waitingFor(commit));
}

const result = await look();
// In one go, so nobody reads half a result.
fs.writeFileSync(`${resultFile(run)}.new`, JSON.stringify(result));
fs.renameSync(`${resultFile(run)}.new`, resultFile(run));
