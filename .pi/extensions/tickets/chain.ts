// Builds approved tickets, several at the same time, see WORKFLOW.md.
// Runs on its own, an approved ticket starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logOfRun, logs, longCommand, makeWorktree, move, moveFeature, moveRefused, newBug, newTicket, openBugs, openPullRequest, openTickets, progressLog, progressOf, project,
	pullRequestOf, readTicket, addComment, askApproval, collidesWithMain, root, runAgain, runOf, saveProgress, sessions, take, tell, tidy, tidyFeature, startStep, treeOf, trees, waitingTickets, writeBody, writeTicket, type FullTicket,
} from "./github.ts";
import { changedBy, featureTree, keep, putIn, startOfTicket, takeOut, wrongWork } from "./branches.ts";
import { deliveryOf, featureText, fill, isSerious, nextJobs, resultWithoutReview, reviewText, ticketOfFinding, type Finding, type Job, type Status, type Ticket } from "./rules.ts";
import { buildAndReview, builderPrompt, buildUntilRight, featureReviewPrompt, newLoop, reviewPrompt, unreliableTests, useAnswer, waitFor, type AfterCi, type Loop } from "./loop.ts";
import { answerOf, branchForCi, isBesideFeature, type Answer, type RedAnswer, type Waiting } from "./ci.ts";
import { anotherBuilder, built, inFeature, orderWasWrong, pullRequestOpen, reviewedGood, sentBack, started, stoppedAt, testFailed, wentOn } from "./steps.ts";
import { agentArgs, readProfile, toolProblemIn, type Profile, type Step } from "./profiles.ts";
import { addScriptLine } from "./progress.ts";
import { keepBusy, oneAtATime, startAgainOnce } from "./schedule.ts";
import { agentsAtOnce, difficultyModels, difficultyNames, featureReviewModel, oneHigher, pullRequestTemplate, redBeforeNewBuilder, ticketTemplate } from "./templates.ts";
import { noteUnreliable } from "./unreliable.ts";

const AGENT_MINUTES = 60;
const LOOK_AT_BOARD = 60_000;
const LOOK_FOR_MERGE = 60_000;

const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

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

/** "git" is for the branches and worktrees of the main folder, a feature for its branch and worktree. */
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

/** Told under the ticket and in the log, the user gets no message. */
async function wentOnByItself(number: number, words: string): Promise<void> {
	await addComment(number, wentOn(words, sessions(progressOf(number))));
	addScriptLine(progressLog, number, words);
}

async function agent(tree: string, number: number, role: "build" | "review" | "feature", profile: Profile & { model: string }, prompt: string, session: string): Promise<void> {
	const args = [
		// The worktree has its own AGENTS.md and ticket tools. An agent gets those of the main folder, what it builds can be broken.
		...["-p", "-na", "-nc", "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...agentArgs(root, profile),
		prompt,
	];
	const log = path.join(logs, `${session}.log`);
	const start = () => longCommand("env", [`TICKET=${number}`, `TICKET_ROLE=${role}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`, "pi", ...args], tree, log, AGENT_MINUTES);
	const name = role === "build" ? "builder" : "reviewer";
	const stopped = startAgainOnce(start, async (error) => {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		if (reason) throw new Problem(reason);
		console.error(error);
		await wentOnByItself(number, `The ${name} stopped halfway, and was started again.`);
	});
	await attempt(stopped, `the ${name} was started again after it stopped halfway, and stopped again, see ${path.basename(log)}`);
}

type Place = { tree: string; move: (number: number, to: Status) => Promise<void> };

async function builder(ticket: FullTicket, { harder, mistakes }: Loop, prompt: string, place: Place = { tree: treeOf(ticket), move }): Promise<void> {
	const { number } = ticket;
	await place.move(number, "Building");
	const difficulty = harder ? fromTeam(() => oneHigher(root, ticket.difficulty!)) : ticket.difficulty;
	const model = modelsOf({ ...ticket, difficulty }).build;
	const session = harder ? `${number}-build-2` : `${number}-build`;
	saveProgress(number, { build: session, question: undefined, problem: undefined });
	startStep(number, "build");
	const by = sessions({ build: session });
	if (harder) {
		const why = mistakes ? `CI was red ${fromTeam(() => redBeforeNewBuilder(root))} times in a row.` : "Two reviews in a row were not good.";
		await addComment(number, anotherBuilder(why, difficulty!, model, by), "another builder");
	} else await addComment(number, started(model, by), "started");
	await agent(place.tree, number, "build", { ...profileOf("build"), model }, prompt, session);
	const { question } = progressOf(number);
	if (question) throw new Question(`the builder asks: ${question}`);
}

/** A pull request that the user can merge, with the message that says so. */
type Ready = { branch: string; message: string };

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

/** Gives nothing for a ticket of a feature, and for one that waits for CI. */
async function build(ticket: FullTicket): Promise<Ready | undefined> {
	const { number } = ticket;
	const loop = progressOf(number).loop ?? newLoop();
	await move(number, loop.atReview ? "Checking" : "Building");
	const start = await alone("git", async () => {
		const start = await startOfTicket(root, ticket);
		await makeWorktree(ticket, start);
		return start;
	});
	saveProgress(number, { branch: branchOf(ticket), ci: undefined, review: undefined, last: undefined, built: undefined, problem: undefined });
	return finish(ticket, start, loop);
}

async function finish(ticket: FullTicket, start: string, loop: Loop): Promise<Ready | undefined> {
	const { number } = ticket;
	const tree = treeOf(ticket);
	const here = (...args: string[]) => command("git", args, tree);
	const reviewModel = modelsOf(ticket).review;

	const outcome = await buildAndReview(loop, {
		build: async () => {
			const build = () => builder(ticket, loop, builderPrompt(loop, start));
			await buildRight(number, tree, start, loop, build, async () => saveProgress(number, { loop }));
			if (!reviewModel) await takeUpdateAsResult(number);
			loop.comeBack = undefined;
			const commit = await here("rev-parse", "HEAD");
			const { last, build: session } = progressOf(number);
			await addComment(number, built(last, sessions({ build: session })), `built ${commit}`);
			const { waiting, again } = waitFor(loop, commit, branchOf(ticket));
			await handOver(number, waiting);
			if (again) await runAgain(again);
		},
		review: async () => (reviewModel ? review(ticket, start, reviewModel, loop.found) : []),
		reviewed: async (found) => {
			if (reviewModel) await tellReview(number, found, loop.failed);
		},
		save: async () => saveProgress(number, { loop }),
	});
	if (outcome === "ci") return;
	if (outcome === "choose") throw new Problem(`after ${loop.failed} reviews it is still not right: ${loop.open.map(({ wrong }) => wrong).join("; ")}`);
	if (ticket.feature) return void (await putInFeature(ticket, start));
	const branch = branchOf(ticket);
	const closes = { part: "Tickets", text: `Closes #${number}. Sessions: ${sessions(progressOf(number))}.` };
	const body = fill(pullRequestTemplate(), [...progressOf(number).result!, closes]);
	const { link, collides } = await pullRequest(ticket.title, branch, body);
	if (collides) {
		await wentOnByItself(number, "The pull request collides with main. It goes back to the builder.");
		await alone("git", () => git("fetch", "-q", "--prune", "origin"));
		return goBack(ticket, "origin/main", "Your branch collides with main.");
	}
	await addComment(number, pullRequestOpen(link, sessions(progressOf(number))));
	await move(number, "Review");
	return { branch, message: reviewText(ticket.title, link, body) };
}

async function pullRequest(title: string, branch: string, body: string): Promise<{ link: string; collides: boolean }> {
	const link = await attempt(openPullRequest(title, branch, body), "the pull request was refused");
	const collides = await attempt(collidesWithMain(link), "GitHub does not say if the pull request can be merged");
	return { link, collides };
}

const pushForCi = ({ commit, branch }: Waiting) => attempt(alone("git", () => git("push", "-q", "--force", "origin", `${commit}:refs/heads/${branch}`)), "the push was refused");

/** Pushes what CI has to test, the watching does the rest. */
async function handOver(number: number, waiting: Waiting): Promise<void> {
	await move(number, "Checking");
	await pushForCi(waiting);
	saveProgress(number, { ci: waiting });
	startStep(number, "CI");
}

const bugs = { open: openBugs, make: (title: string, body: string) => newTicket(title, "Bug", body, "Ideas"), write: writeBody };

/** Tells what CI said, and throws when no builder can solve it. */
async function tellCi(number: number, ci: Waiting, answer: Answer, { next, waiting }: AfterCi): Promise<void> {
	for (const test of unreliableTests(ci, answer)) {
		const bug = await alone("unreliable", () => noteUnreliable(test, number, bugs));
		await wentOnByItself(number, `The test \`${test}\` failed, and passed when it was tried again. It is in #${bug}.`);
	}
	// What is tried again still needs the branch.
	if ((ci.before || isBesideFeature(ci.branch)) && !waiting) await alone("git", () => git("push", "-q", "origin", "--delete", ci.branch));
	const log = ci.before ? `${number}-ci-start.log` : `${number}-ci.log`;
	if (answer.kind !== "green") fs.writeFileSync(path.join(logs, log), await logOfRun(answer.run).catch((error) => error.message));
	if (next === "red") await addComment(number, testFailed((ci.before?.answer ?? (answer as RedAnswer)).failed, sessions({ build: progressOf(number).build })));
	if (next === "retry") await runAgain(answer.run);
	if (next === "broken") throw new Problem(`CI itself failed twice, see ${log}`);
	if (next === "choose") throw new Problem(`CI is still red with a new builder, see ${number}-ci.log`);
	if (next === "elsewhere") throw new NotTheTicket(ci.before!.answer.failed);
}

/** The commit without the work, to see if what failed also fails there. */
const startOfCi = (commit: string, ci: Waiting, answer: Answer): Waiting => ({ commit, branch: branchForCi(`${ci.branch}-start`, false), before: { waiting: ci, answer: answer as RedAnswer } });

/** Goes on where the ticket waited for CI. */
async function answered(number: number, answer: Answer): Promise<Ready | undefined> {
	const ticket = await readTicket(number);
	const { ci: asked, loop = newLoop() } = progressOf(number);
	const ci = asked!;
	const after = useAnswer(loop, ci, answer, fromTeam(() => redBeforeNewBuilder(root)));
	saveProgress(number, { ci: after.waiting, loop });
	await tellCi(number, ci, answer, after);
	if (after.next === "retry") return;
	const start = await alone("git", () => startOfTicket(root, ticket));
	if (after.next === "start") return void (await handOver(number, startOfCi(await git("merge-base", start, ci.commit), ci, answer)));
	if (after.next === "green" && ci.into) return void (await putInFeature(ticket, start, ci));
	return finish(ticket, start, loop);
}

async function allCommitted(tree: string): Promise<void> {
	if (await command("git", ["status", "--porcelain"], tree)) throw new Problem("there are changes without a commit");
}

/** Gives what the reviewer found. */
async function judge(tree: string, number: number, role: "review" | "feature", model: string, prompt: string): Promise<Finding[]> {
	await allCommitted(tree);
	const session = `${number}-review-${Date.now()}`;
	saveProgress(number, { review: session, problem: undefined, said: undefined, result: undefined, found: undefined });
	startStep(number, "review");
	const reviewer = { ...profileOf("review"), model };
	const changed = await changedBy(tree, () => agent(tree, number, role, reviewer, prompt, session));
	if (changed) throw new Problem("the reviewer changed files or commits, so its review does not count");
	const { found } = progressOf(number);
	if (!found) throw new Problem("the reviewer gave no result");
	return found;
}

async function tellReview(number: number, found: Finding[], round: number): Promise<void> {
	const { said, review } = progressOf(number);
	const by = sessions({ review });
	await addComment(number, found.some(isSerious) ? sentBack(round, said!, by) : reviewedGood(said!, by));
}

const lesserToIdeas = async (found: Finding[], label: string, number: number) => {
	for (const finding of found.filter((finding) => !isSerious(finding)))
		await newBug(finding.wrong, ticketOfFinding(ticketTemplate("Bug"), finding), label, number);
};

async function review(ticket: FullTicket, start: string, model: string, before: Finding[]): Promise<Finding[]> {
	await move(ticket.number, "Checking");
	const found = await judge(treeOf(ticket), ticket.number, "review", model, reviewPrompt(start, before));
	await lesserToIdeas(found, ticket.label, ticket.number);
	return found;
}

async function takeUpdateAsResult(number: number): Promise<void> {
	const { last } = progressOf(number);
	if (!last) throw new Problem("the builder gave no update");
	saveProgress(number, { problem: undefined, result: resultWithoutReview(last) });
}

async function hardestOf(inIt: number[]): Promise<Ticket> {
	const rank = ({ difficulty }: Ticket) => fromTeam(() => difficultyNames(root)).indexOf(difficulty!);
	const [hardest] = (await openTickets()).filter((ticket) => inIt.includes(ticket.number)).sort((a, b) => rank(b) - rank(a));
	return hardest;
}

/** Gives their numbers. They get the label and difficulty of the hardest ticket that was built, a feature has no difficulty. */
async function ticketsInFeature(feature: number, inIt: number[], found: Finding[]): Promise<number[]> {
	if (!found.length) return [];
	const hardest = await hardestOf(inIt);
	const numbers: number[] = [];
	for (const finding of found) {
		const body = ticketOfFinding(ticketTemplate("Bug"), finding);
		const number = await newTicket(finding.wrong, "Bug", body, "Ideas");
		await writeTicket(number, body, hardest.label, hardest.difficulty!, [], feature);
		numbers.push(number);
	}
	return numbers;
}

/** GitHub starts it only for a pull request that is open and can be merged. */
async function isTestedByPullRequest(branch: string, commit: string): Promise<boolean> {
	if ((await pullRequestOf(branch))?.state !== "OPEN") return false;
	await alone("git", () => git("fetch", "-q", "origin"));
	return git("merge-tree", "--write-tree", "origin/main", commit).then(
		() => true,
		() => false,
	);
}

/** A feature has no column until the user approves it, so it waits for CI here and not on the board. */
async function isGreen(number: number, loop: Loop, head: string, { waiting, again }: ReturnType<typeof waitFor>): Promise<boolean> {
	await moveFeature(number, "Checking");
	await pushForCi(waiting);
	startStep(number, "CI");
	if (again) await runAgain(again);
	let ci = waiting;
	while (true) {
		const answer = await answerOf(ci, { runOf, logOf: logOfRun }).catch(console.error);
		if (!answer) {
			await wait(LOOK_AT_BOARD);
			continue;
		}
		const after = useAnswer(loop, ci, answer, fromTeam(() => redBeforeNewBuilder(root)));
		await tellCi(number, ci, answer, after);
		if (after.next === "green") return true;
		if (after.next === "red") return false;
		if (after.next === "start") {
			ci = startOfCi(head, ci, answer);
			await pushForCi(ci);
		} else ci = after.waiting!;
	}
}

/** A builder takes main into the branch of the feature, until CI is green with it. */
async function takeMainIntoFeature(feature: FullTicket, branch: string, tree: string, inIt: number[]): Promise<void> {
	const { number } = feature;
	const head = await command("git", ["rev-parse", "HEAD"], tree);
	const { difficulty } = await hardestOf(inIt);
	const loop: Loop = { ...newLoop(), comeBack: { why: "The branch of the feature collides with main.", feature: "origin/main", wanted: await git("rev-parse", "origin/main") } };
	const build = () =>
		builder({ ...feature, difficulty }, loop, builderPrompt(loop, head), { tree, move: moveFeature }).catch((error) => {
			// A feature does not go on with an answer in its text.
			throw error instanceof Question ? new Problem(error.message) : error;
		});
	let green = false;
	while (!green) {
		await buildRight(number, tree, head, loop, build, async () => {});
		loop.comeBack = undefined;
		const commit = await command("git", ["rev-parse", "HEAD"], tree);
		const tested = branchForCi(branch, await isTestedByPullRequest(branch, commit));
		green = await isGreen(number, loop, head, waitFor(loop, commit, tested));
	}
}

/** Reviews what is built of a feature as a whole, and opens its pull request when nothing holds it. */
async function deliver(number: number): Promise<Ready | undefined> {
	const feature = await readTicket(number);
	await moveFeature(number, "Checking");
	const of = { feature: number, featureTitle: feature.title };
	const { branch, tree } = await alone("git", async () => {
		// The last pull request can be merged without being cleaned up yet.
		await git("fetch", "-q", "--prune", "origin");
		await tidyFeature((await startOfTicket(root, of)).replace("/", "-"));
		const branch = await startOfTicket(root, of);
		return { branch, tree: await featureTree(root, trees, branch) };
	});
	const inIt = (await openTickets()).filter((ticket) => ticket.feature === number && ticket.built).map((ticket) => ticket.number);
	const texts = await Promise.all(inIt.map(async (ticket) => `# Ticket ${ticket}\n\n${(await readTicket(ticket)).body}`));
	fs.writeFileSync(path.join(tree, "TICKET.md"), [`# Feature ${number}: ${feature.title}`, feature.body, ...texts].join("\n\n"));

	const loop = progressOf(number).loop ?? newLoop();
	saveProgress(number, { branch });
	const start = await command("git", ["merge-base", "origin/main", "HEAD"], tree);
	const prompt = featureReviewPrompt(start, loop.found);
	const found = await judge(tree, number, "feature", featureReviewModel(root), prompt);

	await lesserToIdeas(found, feature.label, number);
	const holding = await ticketsInFeature(number, inIt, found.filter(isSerious));
	const failed = found.some(isSerious) ? loop.failed + 1 : 0;
	await tellReview(number, found, failed);
	saveProgress(number, { holds: [...(progressOf(number).holds ?? []), ...holding], loop: { ...loop, failed, found: [...loop.found, ...found] } });

	const tickets = await openTickets();
	const unbuilt = tickets.filter((ticket) => ticket.feature === number && ticket.holds && !ticket.built).map((ticket) => ticket.number);
	const first = [...new Set([...holding, ...unbuilt])];
	if (first.length) {
		await moveFeature(number, "Building");
		return void tell("approve", await askApproval(`The pull request of #${number} waits for`, first), first);
	}

	const delivery = deliveryOf(number, inIt, tickets);
	const results = [...inIt.map((ticket) => progressOf(ticket).result!), progressOf(number).result!];
	const body = featureText(pullRequestTemplate(), number, feature.body, results, delivery, sessions(progressOf(number)));
	await attempt(alone("git", () => command("git", ["push", "-q", "origin", branch], tree)), "the push was refused");
	const { link, collides } = await pullRequest(feature.title, branch, body);
	if (collides) {
		await wentOnByItself(number, "The pull request collides with main. It goes back to the builder.");
		await takeMainIntoFeature(feature, branch, tree, inIt);
		return deliver(number);
	}
	await addComment(number, pullRequestOpen(link, sessions(progressOf(number))));
	saveProgress(number, { delivery, deliver: undefined });
	for (const ticket of inIt) await move(ticket, "Review");
	await moveFeature(number, "Review");
	return { branch, message: reviewText(feature.title, link, body) };
}

/** `tested` is the merge of the ticket with its feature that CI said is green. */
async function putInFeature(ticket: FullTicket, feature: string, tested?: Waiting): Promise<void> {
	const why = await alone(`feature-${ticket.feature}`, () => tryToPutIn(ticket, feature, tested));
	if (why) await goBack(ticket, feature, why);
}

/** Gives why the builder has to take the ticket back, or nothing when it is in or CI tests it. */
async function tryToPutIn(ticket: FullTicket, feature: string, tested?: Waiting): Promise<string | undefined> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = await alone("git", () => featureTree(root, trees, feature));
	const here = (...args: string[]) => command("git", args, tree);
	const now = await here("rev-parse", feature);
	// Another ticket can be put in while CI tests, then the two are tested again.
	if (tested?.into?.commit !== now) {
		const collided = await putIn(tree, feature, branch, `Ticket ${number}: into the branch of its feature`);
		if (collided.length) {
			const files = collided.join(", ");
			await addComment(number, orderWasWrong(collided, sessions({ build: progressOf(number).build })));
			return `Your branch collides with ${feature} in ${files}.`;
		}
		const merged = await here("rev-parse", "HEAD");
		await takeOut(tree, feature);
		return void (await handOver(number, { commit: merged, branch, into: { feature, commit: now } }));
	}
	await keep(tree, feature, tested.commit);
	saveProgress(number, { built: true });
	await addComment(number, inFeature(`#${ticket.feature} ${ticket.featureTitle}`, sessions(progressOf(number))));
	// A delivery that stopped is tried again with what is built now.
	if (progressOf(ticket.feature!).problem) {
		await moveFeature(ticket.feature!, "Building");
		saveProgress(ticket.feature!, { problem: undefined });
	}
	await alone("git", async () => {
		await git("worktree", "remove", treeOf(ticket));
		await git("branch", "-q", "-D", branch);
		await git("push", "-q", "origin", "--delete", branch);
	});
}

/** The builder takes `into` in: the branch of the feature, or main. */
async function goBack(ticket: FullTicket, into: string, why: string): Promise<Ready | undefined> {
	const loop = progressOf(ticket.number).loop!;
	// Other tickets can be put in while the builder works.
	loop.comeBack = { why, feature: into, wanted: await git("rev-parse", into) };
	// The builder can stop, then it goes on with this.
	saveProgress(ticket.number, { loop });
	return finish(ticket, into, loop);
}

async function waitForMerges(branches: string[]): Promise<void> {
	let open = branches;
	while (open.length) {
		await wait(LOOK_FOR_MERGE);
		await moveRefused().catch(console.error);
		const states = await Promise.all(open.map(async (branch) => (await pullRequestOf(branch))?.state)).catch(() => undefined);
		if (!states || states.every((state) => state === "OPEN")) continue;
		// Nothing is cleaned up while other tickets are built, so what is not done now is done later.
		const done = await tidy().catch(console.error);
		if (done?.length) tell("merged", `Cleaned up ${done.map((number) => `#${number}`).join(", ")}`);
		const isWaiting = (branch: string) =>
			branch.startsWith("feature/")
				? !!progressOf(Number.parseInt(branch.slice("feature/".length))).delivery
				: fs.existsSync(path.join(trees, branch.replace("ticket/", "")));
		open = open.filter((branch, index) => states[index] !== "CLOSED" && isWaiting(branch));
	}
}

/** For under the ticket, the message to the main agent says more. */
function toDo(error: unknown, isFeature: boolean): string {
	if (error instanceof Question) return "Answer the question in the chat, then it goes on.";
	if (error instanceof NotTheTicket) return "Say in the chat what happens with that test, then it goes on.";
	if (isFeature) return "Say in the chat when the pull request is tried again.";
	return "Say in the chat to try it again, or what has to change.";
}

async function stop(error: unknown, number?: number, isFeature = false): Promise<void> {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	// What is not written at the ticket can not be seen as solved later.
	const tellUnder = async (number: number) => {
		saveProgress(number, { problem, ci: undefined });
		await (isFeature ? moveFeature : move)(number, "Stopped");
		await addComment(number, stoppedAt(problem, toDo(error, isFeature), sessions(progressOf(number))));
	};
	const written = number ? await tellUnder(number).then(() => [number], (error) => (console.error(error), [])) : [];
	if (!number) return tell("stopped", `Stopped: ${problem}`);
	if (error instanceof Question)
		return tell("question", `#${number} waits for you: ${problem}. Ask the user, and put what they choose in the ticket with ticket_go_on. Then it goes on where it was.`, written);
	// The same words for every ticket, so that the queue tells it once.
	if (error instanceof NotTheTicket && written.length)
		return error.tests.forEach((test) => tell("stopped", `The test \`${test}\` failed twice with a ticket, and also on the commit that the ticket started from, so it is not the ticket. Ask the user if the test is solved first, or what else has to happen, and put that in each ticket with ticket_go_on. Then it goes on.`, written));
	const goesOn = isFeature ? "Then ticket_deliver tries it again." : "Put that in the ticket with ticket_go_on, then it goes on where it was.";
	tell("stopped", `#${number} waits for you: ${problem}. Ask the user if it is tried again as it is, or what has to change. ${goesOn}`, written);
}

const branches: string[] = [];

let waitsForCi = false;

async function answers(tickets: Ticket[], busy: number[]): Promise<Job[]> {
	const atCi = tickets.filter((ticket) => ticket.atCi);
	waitsForCi = atCi.length > 0;
	const jobs: Job[] = [];
	for (const { number } of atCi.filter((ticket) => !busy.includes(ticket.number))) {
		const answer = await answerOf(progressOf(number).ci!, { runOf, logOf: logOfRun }).catch(console.error);
		if (answer) jobs.push({ number, review: false, answer });
	}
	return jobs;
}

async function due(busy: number[]): Promise<Job[]> {
	await moveRefused().catch(console.error);
	try {
		const all = await openTickets();
		const jobs = nextJobs(await waitingTickets(), all, project.agent, busy, agentsAtOnce(root), await answers(all, busy));
		if (jobs.length) await alone("git", () => git("fetch", "-q", "--prune", "origin"));
		return jobs;
	} catch (error) {
		// While agents work or CI tests it looks again later, that is not a stop.
		if (!busy.length && !waitsForCi) throw error;
		console.error(error);
		return [];
	}
}

async function run({ number, review, answer }: Job): Promise<void> {
	// Said at once, so that the work before the agent is not seen as a standstill.
	if (!answer) startStep(number, review ? "review" : "build");
	try {
		const ready = review
			? await alone(`feature-${number}`, () => deliver(number))
			: answer
				? await answered(number, answer)
				: await build(await readTicket(number));
		if (!ready) return;
		branches.push(ready.branch);
		const { delivery } = progressOf(number);
		const inIt = review ? [...delivery!.tickets, ...(delivery!.closesFeature ? [number] : [])] : [number];
		tell("test", ready.message, inIt);
	} catch (error) {
		await stop(error, number, review);
	} finally {
		// A wait for CI goes on after the job.
		if (!progressOf(number).ci) saveProgress(number, { running: undefined });
	}
}

// Another window of pi was first.
if (!take(lock)) process.exit();
try {
	await checkAccount();
	await keepBusy(due, run, LOOK_AT_BOARD, () => waitsForCi);
} catch (error) {
	await stop(error);
} finally {
	fs.rmSync(lock, { force: true });
}
await waitForMerges(branches);
