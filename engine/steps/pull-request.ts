// One look at the pull request that brings the branch of a ticket to main. The user merges it.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { collisions, MAIN } from "../../.pi/extensions/tickets/branches.ts";
import { changePullRequest, checkAccount, checksOf, closeAsDone, command, fetchOrigin, git, isIn, openPullRequest, type PullRequest, pullRequestOf, root, runAgain, withOrigin } from "../../.pi/extensions/tickets/github.ts";
import { answerOfChecks, runsOf } from "../../.pi/extensions/tickets/pull-request.ts";
import { type Job, type Result, WAIT } from "../agreement.ts";
import { comment } from "../board.ts";
import { runScript } from "../script.ts";

/** What is done only once in a try, also when a later look still sees what asked for it. */
type Once = { reopened?: boolean; ranAgain?: Record<string, string> };

const onceFile = (run: string) => path.join(run, "once.json");
const readOnce = (run: string): Once => (fs.existsSync(onceFile(run)) ? JSON.parse(fs.readFileSync(onceFile(run), "utf8")) : {});
const saveOnce = (run: string, once: Once) => fs.writeFileSync(onceFile(run), JSON.stringify(once));

// Only the first text of a try may reach the ticket, so a wait without news has none.
const wait = (text = ""): Result => ({ outcome: WAIT, text });

function textOf({ ticket, runs }: Job): { title: string; body: string } {
	const review = runs.findLastIndex(({ agent }) => agent === "reviewer");
	const repairs = runs.slice(review + 1).filter(({ agent, outcome }) => agent === "builder" && outcome === "built");
	const texts = [runs[review]?.text, ...repairs.map(({ text }) => text), `Closes #${ticket.number}`];
	return { title: `Ticket ${ticket.number}: ${ticket.title}`, body: texts.filter(Boolean).join("\n\n").trim() };
}

/** Removes nothing when the branch, here or on GitHub, has a commit that was not merged. */
async function removeBranch({ ticket, step, try: attempt, worktree, branch }: Job, merged: string): Promise<void> {
	const here = await git("branch", "--list", branch);
	// GitHub may have removed it at the merge.
	const onGitHub = await git("branch", "-r", "--list", `origin/${branch}`);
	const tips = [here && branch, onGitHub && `origin/${branch}`].filter((tip) => tip !== "");
	const areMerged = await Promise.all(tips.map((tip) => isIn(tip, merged)));
	if (areMerged.includes(false)) {
		const folder = worktree.replace(os.homedir(), "~");
		await comment(ticket.number, step, attempt, `Not everything of the branch \`${branch}\` was merged, so it and the folder \`${folder}\` are kept. Clean them up yourself.`);
		return;
	}
	if (fs.existsSync(worktree)) await git("worktree", "remove", worktree);
	if (here) await git("branch", "-D", branch);
	if (onGitHub) await withOrigin(() => git("push", "-q", "origin", "--delete", branch));
}

async function followClosed(job: Job, run: string, { url }: PullRequest): Promise<Result> {
	const once = readOnce(run);
	if (job.answer === undefined || once.reopened) return { outcome: "failed", text: `You closed the pull request.\n${url}` };
	await command("gh", ["pr", "reopen", url]);
	saveOnce(run, { ...once, reopened: true });
	return wait();
}

async function followChecks(job: Job, run: string, { url }: PullRequest): Promise<Result> {
	const once = readOnce(run);
	const answer = answerOfChecks(await checksOf(job.branch), once.ranAgain ?? {});
	if (answer.state === "checks") return wait();
	if (answer.state === "ready") return wait(`The pull request is ready, you can merge it.\n${url}`);
	if (answer.state === "run again" && job.answer !== undefined && !once.ranAgain) {
		for (const id of runsOf(answer.checks)) await runAgain(id);
		saveOnce(run, { ...once, ranAgain: Object.fromEntries(answer.checks.map(({ name, link }) => [name, link])) });
		return wait();
	}
	const failed = answer.state === "failed" ? answer.failed : answer.checks.map(({ name }) => name);
	return { outcome: "failed", text: `These checks of the pull request failed: ${failed.map((name) => `"${name}"`).join(", ")}.\n${url}` };
}

async function followOpen(job: Job, run: string, request: PullRequest): Promise<Result> {
	const { title, body } = textOf(job);
	if (request.title !== title || request.body !== body) await changePullRequest(job.branch, title, body);
	const collided = await collisions(root, MAIN, request.headRefOid);
	if (collided.length) return { outcome: "collides", text: `The pull request collides with \`main\` in ${collided.join(", ")}.\n${request.url}` };
	return followChecks(job, run, request);
}

async function look(job: Job, run: string): Promise<Result> {
	await checkAccount();
	// Asked before the fetch, so that what is merged by then is also seen in git.
	const request = await pullRequestOf(job.branch);
	await fetchOrigin();
	if (!request) {
		const { title, body } = textOf(job);
		await openPullRequest(title, job.branch, body);
		return wait();
	}
	if (request.state === "MERGED") {
		await closeAsDone(job.ticket.number);
		await removeBranch(job, request.headRefOid);
		return { outcome: "merged", text: `Merged into \`main\`.\n${request.url}` };
	}
	return request.state === "CLOSED" ? followClosed(job, run, request) : followOpen(job, run, request);
}

await runScript(look);
