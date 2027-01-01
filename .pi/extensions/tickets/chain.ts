// Builds approved tickets, several at the same time, see WORKFLOW.md.
// Runs on its own, an approved ticket starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logOfRun, logs, longCommand, makeWorktree, move, moveRefused, newBug, newTicket, openBugs, openTickets, progressOf, project,
	readTicket, addComment, fetchOrigin, root, runAgain, runOf, saveProgress, sessions, take, tell, startStep, treeOf, waitingTickets, writeBody, withOrigin, stopLeftAgent, TookTooLong, type FullTicket,
} from "./github.ts";
import { changedBy, DEV, hasDev, mergeWithDev, wrongWork } from "./branches.ts";
import { isSerious, mayStart, nextJobs, resultWithoutReview, withRepair, ticketOfFinding, type Finding, type Job, type Status, type Ticket } from "./rules.ts";
import { buildAndReview, builderPrompt, buildUntilRight, newLoop, reviewPrompt, unreliableTests, useAnswer, type AfterCi, type Loop } from "./loop.ts";
import { answerOf, type Answer, type RedAnswer, type Waiting } from "./ci.ts";
import { anotherBuilder, built, inDev, orderWasWrong, reviewedGood, sentBack, started, stoppedAt, testFailed } from "./steps.ts";
import { agentArgs, readProfile, toolProblemIn, type Profile, type Step } from "./profiles.ts";
import { triedAgain, wentOnByItself } from "./progress.ts";
import { roomForAgent } from "./computer.ts";
import { keepBusy, oneAtATime, startAgainOnce } from "./schedule.ts";
import { overTimeText } from "./standstill.ts";
import { difficultyModels, longestMinutes, oneHigher, redBeforeNewBuilder, ticketTemplate } from "./templates.ts";
import { noteUnreliable } from "./unreliable.ts";

const AGENT_MINUTES = 60;
const LOOK_AT_BOARD = 60_000;

class Problem extends Error {}
class Question extends Problem {}
/** What fails also fails without the ticket. */
class NotTheTicket extends Problem {
	tests: string[];
	constructor(tests: string[]) {
		super(`it is not this ticket. What failed twice also fails on the commit that it started from: ${tests.map((test) => `\`${test}\``).join(", ")}`);
		this.tests = tests;
	}
}

/** "git" is for the branches and worktrees of the main folder. */
const alone = oneAtATime();

async function attempt<T>(work: Promise<T>, problem: string): Promise<T> {
	return work.catch((error) => {
		throw error instanceof Problem ? error : new Problem(problem);
	});
}

/** Read before the agent starts, so that what is wrong in the team files is told. */
function fromTeam<T>(read: () => T): T {
	try {
		return read();
	} catch (error) {
		throw new Problem((error as Error).message);
	}
}

const profileOf = (step: Step): Profile => fromTeam(() => readProfile(root, step));
const modelsOf = ({ difficulty }: FullTicket) => fromTeam(() => difficultyModels(root, difficulty!));

async function agent(tree: string, number: number, role: "build" | "review", profile: Profile & { model: string }, prompt: string, session: string): Promise<void> {
	const args = [
		// The worktree has its own AGENTS.md and ticket tools. An agent gets those of the main folder, what it builds can be broken.
		...["-p", "-na", "-nc", "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...agentArgs(root, profile),
		prompt,
	];
	const log = path.join(logs, `${session}.log`);
	const longest = fromTeam(() => longestMinutes(root))[role];
	const minutes = () => (progressOf(number).triedAgain?.includes(role) ? AGENT_MINUTES : longest);
	const start = () => longCommand("env", [`TICKET=${number}`, `TICKET_ROLE=${role}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`, "pi", ...args], tree, log, minutes(), (agent) => saveProgress(number, { agent }));
	await stopLeftAgent(number);
	const name = role === "build" ? "builder" : "reviewer";
	const stopped = startAgainOnce(start, async (error) => {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		if (reason) throw new Problem(reason);
		console.error(error);
		startStep(number, role);
		await triedAgain(number, role, error instanceof TookTooLong ? overTimeText(`The ${name}`, longest) : `The ${name} stopped halfway, and was started again.`);
	}).finally(() => saveProgress(number, { agent: undefined }));
	await attempt(stopped, `the ${name} was started again once, and stopped again, see ${path.basename(log)}`);
}

/** While it waits, the step is not over its time. */
async function roomFor(number: number, step: "build" | "review"): Promise<void> {
	saveProgress(number, { running: { step, since: Date.now(), pid: process.pid, waits: true } });
	await roomForAgent();
	startStep(number, step);
}

async function builder(ticket: FullTicket, { harder }: Loop, prompt: string): Promise<void> {
	const { number } = ticket;
	await roomFor(number, "build");
	await move(number, "Building");
	const difficulty = harder ? fromTeam(() => oneHigher(root, ticket.difficulty!)) : ticket.difficulty;
	const model = modelsOf({ ...ticket, difficulty }).build;
	const session = harder ? `${number}-build-2` : `${number}-build`;
	saveProgress(number, { build: session, question: undefined, problem: undefined });
	const by = sessions({ build: session });
	if (harder) {
		const why = `CI was red ${fromTeam(() => redBeforeNewBuilder(root))} times in a row.`;
		await addComment(number, anotherBuilder(why, difficulty!, model, by), "another builder");
	} else await addComment(number, started(model, by), "started");
	await agent(treeOf(ticket), number, "build", { ...profileOf("build"), model }, prompt, session);
	const { question } = progressOf(number);
	if (question) throw new Question(`the builder asks: ${question}`);
}

/** What a script refuses goes back, and the branch that it had to take in has to be there. */
async function buildRight(number: number, tree: string, start: string, loop: Loop, build: () => Promise<void>, save: () => Promise<void>): Promise<void> {
	const refused = await buildUntilRight(loop, {
		build,
		wrong: () => wrongWork(tree, start, project.email),
		save,
		goesBack: (refused) => wentOnByItself(number, `The builder got its work back. ${refused.join(" ")}`),
	});
	if (refused.length) throw new Problem(`the builder got its work back once, and it is still wrong. ${refused.join(" ")}`);
	if (loop.comeBack) await attempt(command("git", ["merge-base", "--is-ancestor", loop.comeBack.wanted, "HEAD"], tree), "the branch that it had to take in is not merged in");
}

async function build(ticket: FullTicket): Promise<void> {
	const { number } = ticket;
	const loop = progressOf(number).loop ?? newLoop();
	await move(number, loop.atReview ? "Checking" : "Building");
	await alone("git", () => makeWorktree(ticket, DEV));
	const inDev = loop.bringsMain ? progressOf(number).inDev : undefined;
	saveProgress(number, { branch: branchOf(ticket), ci: undefined, review: undefined, last: undefined, inDev, problem: undefined });
	await finish(ticket, loop);
}

async function finish(ticket: FullTicket, loop: Loop): Promise<void> {
	const { number } = ticket;
	const tree = treeOf(ticket);
	const reviewModel = modelsOf(ticket).review;
	const save = async () => saveProgress(number, { loop });

	const outcome = await buildAndReview(loop, {
		build: async () => {
			do {
				await buildRight(number, tree, DEV, loop, () => builder(ticket, loop, builderPrompt(loop, DEV)), save);
				// What the ticket itself does stays the text of the pull request.
				if (!reviewModel && !loop.bringsMain) await takeUpdateAsResult(number);
				loop.comeBack = undefined;
				const { last, build: session } = progressOf(number);
				await addComment(number, built(last, sessions({ build: session })), `built ${await command("git", ["rev-parse", "HEAD"], tree)}`);
			} while (!(await testWithDev(ticket, loop)));
		},
		review: async () => (reviewModel ? review(ticket, DEV, reviewModel) : []),
		reviewed: async (found) => {
			if (reviewModel) await tellReview(number, found);
			// What the builder says from now on is about the repair.
			if (loop.open.length) saveProgress(number, { last: undefined });
		},
		save,
	});
	if (outcome === "ci") return;
	await putInDev(ticket, loop);
}

/** CI tests the ticket merged with dev. Gives false when the two collide, then it is for the builder. */
async function testWithDev(ticket: FullTicket, loop: Loop): Promise<boolean> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const { dev, commit, collided } = await mergeWithDev(root, branch, `Ticket ${number}: into dev`);
	if (collided) {
		await addComment(number, orderWasWrong(collided, sessions({ build: progressOf(number).build })));
		loop.comeBack = { why: `Your branch collides with ${DEV} in ${collided.join(", ")}.`, branch: DEV, wanted: dev };
		// What CI said was about the work before this.
		loop.mistakes = undefined;
		// The builder can stop, then it goes on with this.
		saveProgress(number, { loop });
		return false;
	}
	await handOver(number, { commit, branch, into: { branch: DEV, commit: dev } });
	return true;
}

/** The commit that CI tested becomes dev. When dev moved meanwhile, the ticket is merged and tested again. */
async function putInDev(ticket: FullTicket, loop: Loop): Promise<void> {
	const { number } = ticket;
	const { commit, into } = loop.tested!;
	const putIn = withOrigin(async () => {
		await git("fetch", "-q", "origin");
		if (into?.commit !== (await git("rev-parse", DEV))) return false;
		await git("push", "-q", "origin", `${commit}:refs/heads/dev`);
		// Before another process sees the new dev.
		const { result, last } = progressOf(number);
		saveProgress(number, { inDev: commit, result: loop.open.length ? withRepair(result!, last) : result, loop: { ...loop, bringsMain: undefined } });
		return true;
	});
	if (!(await attempt(putIn, "the push to dev was refused"))) {
		if (!(await testWithDev(ticket, loop))) await finish(ticket, loop);
		return;
	}
	await addComment(number, inDev(sessions(progressOf(number))));
	const branch = branchOf(ticket);
	await alone("git", async () => {
		await git("worktree", "remove", treeOf(ticket));
		await git("branch", "-q", "-D", branch);
	});
	await withOrigin(() => git("push", "-q", "origin", "--delete", branch));
}

const pushForCi = ({ commit, branch }: Waiting) => attempt(withOrigin(() => git("push", "-q", "--force", "origin", `${commit}:refs/heads/${branch}`)), "the push was refused");

/** Pushes what CI has to test, the watching does the rest. */
async function handOver(number: number, waiting: Waiting): Promise<void> {
	await move(number, "Checking");
	await pushForCi(waiting);
	saveProgress(number, { ci: waiting });
	startStep(number, "CI");
}

const bugs = { open: openBugs, make: (title: string, body: string, column: Status) => newTicket(title, "Bug", body, column), write: writeBody, move };

/** Tells what CI said, and throws when no builder can solve it. */
async function tellCi(number: number, ci: Waiting, answer: Answer, { next, waiting }: AfterCi): Promise<void> {
	for (const test of unreliableTests(ci, answer)) {
		const bug = await alone("unreliable", () => noteUnreliable(test, number, bugs));
		await wentOnByItself(number, `The test \`${test}\` failed, and passed when it was tried again. It is in #${bug}.`);
	}
	// What is tried again still needs the branch.
	if (ci.before && !waiting) await withOrigin(() => git("push", "-q", "origin", "--delete", ci.branch));
	const log = ci.before ? `${number}-ci-start.log` : `${number}-ci.log`;
	if (answer.kind !== "green") fs.writeFileSync(path.join(logs, log), await logOfRun(answer.run).catch((error) => error.message));
	if (next === "red") await addComment(number, testFailed((ci.before?.answer ?? (answer as RedAnswer)).failed, sessions({ build: progressOf(number).build })));
	if (next === "retry") await runAgain(answer.run);
	if (next === "broken") throw new Problem(`CI itself failed twice, see ${log}`);
	if (next === "choose") throw new Problem(`CI is still red with a new builder, see ${number}-ci.log`);
	if (next === "elsewhere") throw new NotTheTicket(ci.before!.answer.failed);
}

/** The commit without the work, to see if what failed also fails there. */
const startOfCi = (commit: string, ci: Waiting, answer: Answer): Waiting => ({ commit, branch: `${ci.branch}-start`, before: { waiting: ci, answer: answer as RedAnswer } });

/** Goes on where the ticket waited for CI. */
async function answered(number: number, answer: Answer): Promise<void> {
	const ticket = await readTicket(number);
	const { ci: asked, loop = newLoop() } = progressOf(number);
	const ci = asked!;
	const after = useAnswer(loop, ci, answer, fromTeam(() => redBeforeNewBuilder(root)));
	saveProgress(number, { ci: after.waiting, loop });
	await tellCi(number, ci, answer, after);
	// The longest time counts for each run.
	if (after.next === "retry") return startStep(number, "CI");
	if (after.next === "start") return handOver(number, startOfCi(await git("merge-base", DEV, ci.commit), ci, answer));
	if (after.next === "green" && !loop.atReview) return putInDev(ticket, loop);
	await finish(ticket, loop);
}

async function allCommitted(tree: string): Promise<void> {
	if (await command("git", ["status", "--porcelain"], tree)) throw new Problem("there are changes without a commit");
}

/** Gives what the reviewer found. */
async function judge(tree: string, number: number, model: string, prompt: string): Promise<Finding[]> {
	await allCommitted(tree);
	const session = `${number}-review-${Date.now()}`;
	saveProgress(number, { review: session, problem: undefined, said: undefined, result: undefined, found: undefined });
	const reviewer = { ...profileOf("review"), model };
	const changed = await changedBy(tree, () => agent(tree, number, "review", reviewer, prompt, session));
	if (changed) throw new Problem("the reviewer changed files or commits, so its review does not count");
	const { found } = progressOf(number);
	if (!found) throw new Problem("the reviewer gave no result");
	return found;
}

async function tellReview(number: number, found: Finding[]): Promise<void> {
	const { said, review } = progressOf(number);
	const by = sessions({ review });
	await addComment(number, found.some(isSerious) ? sentBack(said!, by) : reviewedGood(said!, by));
}

const lesserToIdeas = async (found: Finding[], label: string, number: number) => {
	for (const finding of found.filter((finding) => !isSerious(finding)))
		await newBug(finding.wrong, ticketOfFinding(ticketTemplate("Bug"), finding), label, number);
};

async function review(ticket: FullTicket, start: string, model: string): Promise<Finding[]> {
	await roomFor(ticket.number, "review");
	await move(ticket.number, "Checking");
	const found = await judge(treeOf(ticket), ticket.number, model, reviewPrompt(start));
	await lesserToIdeas(found, ticket.label, ticket.number);
	return found;
}

async function takeUpdateAsResult(number: number): Promise<void> {
	const { last } = progressOf(number);
	if (!last) throw new Problem("the builder gave no update");
	saveProgress(number, { problem: undefined, result: resultWithoutReview(last) });
}

/** For under the ticket, the message to the main agent says more. */
function toDo(error: unknown): string {
	if (error instanceof Question) return "Answer the question in the chat, then it goes on.";
	if (error instanceof NotTheTicket) return "Say in the chat what happens with that test, then it goes on.";
	return "Say in the chat to try it again, or what has to change.";
}

async function stop(error: unknown, number?: number): Promise<void> {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	// What is not written at the ticket can not be seen as solved later.
	const tellUnder = async (number: number) => {
		saveProgress(number, { problem, ci: undefined });
		await move(number, "Stopped");
		await addComment(number, stoppedAt(problem, toDo(error), sessions(progressOf(number))));
	};
	const written = number ? await tellUnder(number).then(() => [number], (error) => (console.error(error), [])) : [];
	if (!number) return tell("stopped", `Stopped: ${problem}`);
	if (error instanceof Question)
		return tell("question", `#${number} waits for you: ${problem}. Ask the user, and put what they choose in the ticket with ticket_go_on. Then it goes on where it was.`, written);
	// The same words for every ticket, so that the queue tells it once.
	if (error instanceof NotTheTicket && written.length)
		return error.tests.forEach((test) => tell("stopped", `The test \`${test}\` failed twice with a ticket, and also on the commit that the ticket started from, so it is not the ticket. Ask the user if the test is solved first, or what else has to happen, and put that in each ticket with ticket_go_on. Then it goes on.`, written));
	tell("stopped", `#${number} waits for you: ${problem}. Ask the user if it is tried again as it is, or what has to change. Put that in the ticket with ticket_go_on, then it goes on where it was.`, written);
}

let waitsForCi = false;

async function answers(tickets: Ticket[], busy: number[]): Promise<Job[]> {
	const atCi = tickets.filter((ticket) => ticket.atCi);
	waitsForCi = atCi.length > 0;
	const jobs: Job[] = [];
	for (const { number } of atCi.filter((ticket) => !busy.includes(ticket.number))) {
		const answer = await answerOf(progressOf(number).ci!, { runOf, logOf: logOfRun }).catch(console.error);
		if (answer) jobs.push({ number, answer });
	}
	return jobs;
}

async function due(busy: number[]): Promise<Job[]> {
	await moveRefused().catch(console.error);
	try {
		const all = await openTickets();
		const jobs = nextJobs(await waitingTickets(), all, project.agent, busy, await answers(all, busy));
		if (jobs.length) await fetchOrigin();
		return jobs;
	} catch (error) {
		// While agents work or CI tests it looks again later, that is not a stop.
		if (!busy.length && !waitsForCi) throw error;
		console.error(error);
		return [];
	}
}

/** It stays in Approved until there is room, and the board can have changed by then. */
async function buildApproved(number: number): Promise<void> {
	await roomFor(number, "build");
	const all = await openTickets();
	const ticket = all.find((other) => other.number === number);
	if (ticket && mayStart(ticket, all, project.agent)) await build(await readTicket(number));
}

async function run({ number, answer }: Job): Promise<void> {
	try {
		await (answer ? answered(number, answer) : buildApproved(number));
	} catch (error) {
		await stop(error, number);
	} finally {
		// A wait for CI goes on after the job.
		if (!progressOf(number).ci) saveProgress(number, { running: undefined });
	}
}

// Another window of pi was first.
if (!take(lock)) process.exit();
try {
	await checkAccount();
	if (!(await hasDev(root))) await withOrigin(() => git("push", "-q", "origin", "origin/main:refs/heads/dev"));
	await keepBusy(due, run, LOOK_AT_BOARD, () => waitsForCi);
} catch (error) {
	await stop(error);
} finally {
	fs.rmSync(lock, { force: true });
}
