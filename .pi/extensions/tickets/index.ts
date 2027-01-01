import type { ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import type { Socket } from "node:net";
import * as path from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { SessionManager, type ExtensionAPI, type ExtensionContext, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { checkAccount, closeAsSame, commentsFile, fetchOrigin, giveEyes, isAlive, isTaken, keepLock, lock, logs, move, newBug, newTicket, nextMilestone, openTickets, placeInColumn, progressLog, progressOf, project, pullRequestFile, putUnder, queueFile, readTicket, root, saidLog, say, putInNext, setDifficulty, setWaits, signal, sortLock, startScript, tell, tidy, trees, waitingTickets, writeTicket, writeBody, writtenSince, moveRefused, addComment, addReason, saveProgress, sessions } from "./github.ts";
import { addFindings, addLine, addProposal, closedQuestions, decisions, giveAtStart, gitStatus, LINE_KINDS, linesOf, openQuestions, readLog, showLines } from "./progress.ts";
import { changeQueue, finish, isForBrief, listQueue, offer, put, putRefused, questionAnswered, readQueue, rememberLookedAt, settle, startKeeping, takeFirst, takeForBriefs, withTickets, type Item } from "./queue.ts";
import { addAgain, addToRefiner, refinerOf, startRound } from "./refiners.ts";
import { approvedFeatures, commentsText, explain, fill, FOR_LATER, hasQuestion, isAnswered, LABELS, line, list, type News, outsiderNote, pointsText, questionText, PLACES_TO_PROPOSE, proposalText, readNews, refused, STATUSES, toApprove, hasWorkForChain, toRefine, wrongBack, wrongToNext, neededText, wrongClose, wrongFeature, wrongFound, wrongKeptText, wrongNew, wrongOrder, wrongParts, wrongPlace, wrongReply, wrongToKeep, wrongText, wrongToPlan, wrongToRewrite, wrongUpdate, wrongWaits, WEIGHTS, findingsText, isSerious, wrongResult, withAnswer, wrongAnswer, wrongReasons, type Ticket, type Wait } from "./rules.ts";
import { briefsOf } from "./brief.ts";
import { approveByYes } from "./approve.ts";
import { readPullRequest } from "./pull-request.ts";
import { built, goesOn, waits, wrongComment } from "./steps.ts";
import { readComments, rewrite, takeComments, toRefineFor, toSort } from "./comments.ts";
import { mistakesOf, mistakeText, readPitfalls, wrongLesson } from "./lessons.ts";
import { wrongTools, readNamedProfile } from "./profiles.ts";
import { startHost } from "./host.ts";
import { giveLiveList } from "./live-list.ts";
import { stopCommands } from "./commands.ts";
import { handoverTool, researchTool } from "./research.ts";
import { reloadWhenNewer } from "./reload.ts";
import { type Entry, messagesOf, messageWithCall } from "./session-log.ts";
import { briefWords, difficultyNames, featureTemplate, keeperLimits, lessonLimits, pullRequestTemplate, queueTimes, ticketTemplate } from "./templates.ts";

const LOOK_AT_BOARD = 60_000;

const answer = (text: string) => ({ content: [{ type: "text" as const, text }], details: {} });

const Parts = Type.Array(Type.Object({ part: Type.String(), text: Type.String() }));
const difficultyType = () => StringEnum(difficultyNames(root));
const DIFFICULTIES = "Simple is searching, measuring and general work. Light is text or a small bug. Normal is a new setting. Heavy is more parts at once, such as splits.";

function refuse(reason: string | undefined): void {
	if (reason) throw new Error(reason);
}

const entriesOf = (ctx: ExtensionContext) => ctx.sessionManager.getEntries() as Entry[];
const ownProfile = () => process.env.TICKET_PROFILE ?? "host";

/** The progress log is written next to the session, see keep-log.ts. */
function followSession(pi: ExtensionAPI): void {
	let follower: ChildProcess | undefined;
	pi.on("session_start", async (_event, ctx) => {
		const file = ctx.sessionManager.getSessionFile();
		if (!file) return;
		follower = startScript("keep-log", [file, ctx.hasUI, entriesOf(ctx).at(-1)?.id ?? ""], "pipe");
		// pi does not wait for it.
		(follower.stdin as Socket).unref();
	});
	pi.on("session_shutdown", async () => void follower?.stdin!.end());
}

const LOG_LINES = { open: openQuestions, closed: closedQuestions, decided: decisions };

function logTools(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_log",
		label: "Add a line to the progress log",
		description: "Add one line to the progress log of a ticket. The tool sets the time. Kinds: decided is what the user said, or what is in the text of a ticket that the user approved. chosen is what you picked by yourself. found is what was found or measured. question is what is still open. words is a few words. quote is copied exactly from the message of this session that the line comes from, for decided by the user it is the sentence of the user. approved_in is the approved ticket that has the decision. closes is the number of the line with the question that this line closes. The status of a ticket does not go in the log.",
		promptSnippet: "Write down what was decided, chosen, found or is still open",
		parameters: Type.Object({ ticket: Type.Integer(), kind: StringEnum(LINE_KINDS), words: Type.String(), quote: Type.String(), approved_in: Type.Optional(Type.Integer()), closes: Type.Optional(Type.Integer()) }),
		async execute(_id, draft, _signal, _onUpdate, ctx) {
			const approvedStatus = draft.approved_in === undefined ? undefined : (await readTicket(draft.approved_in)).status;
			addLine(progressLog, draft, {
				profile: ownProfile(),
				session: ctx.sessionManager.getSessionId(),
				messages: messagesOf(entriesOf(ctx)),
				hasUser: ctx.hasUI,
				approvedStatus,
			});
			return answer(`Written in the log of #${draft.ticket}.`);
		},
	});

	pi.registerTool({
		name: "ticket_log_read",
		label: "Read the progress log",
		description: "Ask the progress log. ask is open for the questions that are still open, closed for the questions that are closed and what closed them, decided for what was decided in all tickets with the newest last, or ticket for everything about the ticket with the number ticket: its status, its text and its lines.",
		promptSnippet: "See what is open, closed, decided, or everything about one ticket",
		parameters: Type.Object({ ask: StringEnum(["open", "closed", "decided", "ticket"] as const), ticket: Type.Optional(Type.Integer()) }),
		async execute(_id, { ask, ticket: number }) {
			if (ask !== "ticket") return answer(showLines(LOG_LINES[ask](readLog(progressLog))));
			if (number === undefined) throw new Error("Give the number of the ticket.");
			const ticket = await readTicket(number);
			const status = `Board: ${ticket.status}. Git: ${await gitStatus(root, number)}`;
			const lines = showLines(linesOf(readLog(progressLog), number));
			return answer(`#${number} ${ticket.title}${outsiderNote(ticket.author, project.agent)}\n${status}\n\n${ticket.body}\n\nLog:\n${lines}`);
		},
	});
}

const messageOfCall = (ctx: ExtensionContext, id: string) => ({ session: ctx.sessionManager.getSessionId(), id: messageWithCall(entriesOf(ctx), id)! });

function resultTool(pi: ExtensionAPI, number: number): void {
	const Found = Type.Array(Type.Object({ weight: StringEnum(WEIGHTS), wrong: Type.String(), where: Type.String(), seen: Type.String(), should: Type.String(), pitfall: Type.String() }));
	pi.registerTool({
		name: "ticket_result",
		label: "Give the result of the review",
		description: `Give the result of your review. Call it once before you stop, also when you found nothing. found has everything you found, as many as there are, and is empty when there is nothing. weight: breaking is something that worked and is broken or lost, high is a line of the ticket that does not work in normal use, medium is a rare case or makes the next change harder, low can be nicer. wrong is what is wrong, one line of at most 72 characters, where is the file and line, seen is how you saw it, should is what has to happen, pitfall is the name of the pitfall or "new". Breaking and high go back to be solved, medium and low become tickets. parts is the text of the pull request, give it always, also when something goes back: then write it as it is when that is solved. Every part is required, write None when there is nothing to say, but not where it says never None. ${explain(pullRequestTemplate())}`,
		promptSnippet: "Give what you found, and the text of the pull request",
		parameters: Type.Object({ found: Found, parts: Parts }),
		async execute(id, { found, parts }, _signal, _onUpdate, ctx) {
			refuse(wrongResult(pullRequestTemplate(), found, parts, [...readPitfalls(root).keys()]));
			const said = found.some(isSerious) ? findingsText(found) : fill(pullRequestTemplate(), [...parts, { part: "Tickets", text: `#${number}` }]);
			saveProgress(number, { found, result: parts, said });
			addFindings(progressLog, number, ownProfile(), messageOfCall(ctx, id), found);
			return answer(`The result of #${number} is saved.`);
		},
	});
}

function checkTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_check",
		label: "Give what you found in a ticket",
		description: "Give what you found in the text of one ticket. Call it once for each ticket, also when you found nothing. points has one point for each place where a builder would have to guess, each thing that is not true in the code, and each choice that is hidden in the text, and is empty when there is nothing. All points of a ticket together have at most 300 words. It changes nothing in the ticket.",
		promptSnippet: "Give what you found in one ticket",
		parameters: Type.Object({ number: Type.Integer(), points: Type.Array(Type.String()) }),
		async execute(_id, { number, points }) {
			if (points.length) refuse(wrongReply(pointsText(points)));
			saveProgress(number, { points });
			return answer(`The check of #${number} is saved.`);
		},
	});
}

function questionTool(pi: ExtensionAPI, number: number): void {
	pi.registerTool({
		name: "ticket_question",
		label: "Ask the user and stop",
		description: "Only when the ticket leaves a choice open that someone would notice: stop with one question for the user. One paragraph, at most 280 characters, for someone who does not read code. You get the ticket back with the answer.",
		promptSnippet: "Stop with a question that the ticket leaves open",
		parameters: Type.Object({ question: Type.String() }),
		async execute(id, { question }, _signal, _onUpdate, ctx) {
			refuse(wrongUpdate(question));
			saveProgress(number, { question: question.trim() });
			// A ticket that is not clear is a mistake of the refiner.
			addFindings(progressLog, number, ownProfile(), messageOfCall(ctx, id), [{ wrong: question.trim(), pitfall: "new", skill: "write-tickets" }]);
			return { ...answer("The question goes to the user. Stop now."), terminate: true };
		},
	});
}

function updateTool(pi: ExtensionAPI, number: number): void {
	pi.registerTool({
		name: "ticket_update",
		label: "Update the ticket",
		description: "Tell in simple words how it goes with your ticket. One paragraph, at most 280 characters. It replaces your last update. Call it before you stop, for someone who does not read code: what works now, and what is not solved.",
		promptSnippet: "Tell how it goes with your ticket",
		parameters: Type.Object({ text: Type.String() }),
		async execute(_id, { text }) {
			refuse(wrongUpdate(text) ?? wrongComment(built(text.trim(), sessions({ build: progressOf(number).build }))));
			saveProgress(number, { last: text.trim() });
			return answer(`The update of #${number} is saved.`);
		},
	});
}

function foundTool(pi: ExtensionAPI, number: number): void {
	const limited = process.env.TICKET_ROLE === "build";
	pi.registerTool({
		name: "ticket_found",
		label: "Report a bug outside the ticket",
		description: `Report a bug that does not belong to your ticket, instead of solving it. The text tells what goes wrong, and when: one paragraph, at most 280 characters. The title is at most 72 characters.${limited ? " At most 3 in a session." : ""}`,
		promptSnippet: "Report a bug that is outside your ticket",
		parameters: Type.Object({ title: Type.String(), text: Type.String(), label: StringEnum(LABELS) }),
		async execute(_id, { title, text, label }, _signal, _onUpdate, ctx) {
			const found = ctx.sessionManager.getEntries().filter((entry) => entry.type === "custom" && entry.customType === "ticket_found");
			refuse(wrongFound(title, text, limited ? found.length : 0));
			pi.appendEntry("ticket_found");
			return answer(`#${await newBug(title.trim(), text.trim(), label, number)} is in Ideas.`);
		},
	});
}

/** pi starts without a tool that it does not know, so the agent stops before its first turn. */
function checkTools(pi: ExtensionAPI, wanted: string[]): void {
	const wrong = () => wrongTools(wanted, pi.getAllTools().map(({ name }) => name));
	pi.on("before_agent_start", async () => {
		// An MCP server can still be connecting.
		if (wrong()) await Promise.allSettled(pi.getPendingNamespaces().map(({ ready }) => ready));
		const reason = wrong();
		if (!reason) return;
		console.error(reason);
		process.exit(1);
	});
}

const isPlanner = () => process.env.TICKET_ROLE === "plan";
const isRefiner = () => process.env.TICKET_ROLE === "refine";
const isKeeper = () => process.env.TICKET_ROLE === "keep";
/** They work by themselves, so nobody sees it when they change what is being built. */
const worksByItself = () => isPlanner() || isRefiner();

/** The process that started this refiner. */
const ownRefiner = () => Number(process.env.REFINER);

function withOtherRefiners(tickets: Ticket[]): Ticket[] {
	const queue = readQueue(queueFile);
	return tickets.map((ticket) => {
		const refiner = refinerOf(queue, ticket.number, isAlive);
		return { ...ticket, hasOtherRefiner: !!refiner && refiner.pid !== ownRefiner() };
	});
}

/** So that the others see it, and the user hears of it at the end of this round. */
function workOn(number: number): void {
	if (isRefiner()) changeQueue(queueFile, (queue) => addToRefiner(queue, ownRefiner(), number));
}

function readingTools(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_list",
		label: "List tickets",
		description: "The open tickets, one line each. Ideas and Backlog are only counted, ask for them with their status.",
		promptSnippet: "One line for each open ticket",
		parameters: Type.Object({ status: Type.Optional(StringEnum(STATUSES)) }),
		async execute(_id, { status }) {
			const tickets = list(isRefiner() ? withOtherRefiners(await openTickets()) : await openTickets(), project.agent, status);
			return answer(isPlanner() ? `${tickets}\nNext milestone: ${await nextMilestone()}` : tickets);
		},
	});

	pi.registerTool({
		name: "ticket_read",
		label: "Read a ticket",
		description: "The text of one ticket and the conversation under it, in order and with who said what, without the updates of the agents and without its history.",
		promptSnippet: "Read one ticket",
		parameters: Type.Object({ number: Type.Integer() }),
		async execute(_id, { number }) {
			const ticket = await readTicket(number);
			if (isKeeper()) changeQueue(queueFile, (queue) => rememberLookedAt(queue, number, ticket.body));
			const waits = ticket.blockers.map((other) => `#${other}`).join(", ") || "nothing";
			const place = `Waits for ${waits}.${ticket.feature ? ` Under #${ticket.feature}.` : ""}`;
			return answer(`#${number} ${ticket.status} ${ticket.title}${outsiderNote(ticket.author, project.agent)}\n${place}\n\n${ticket.body}${commentsText(ticket.comments, project.agent)}`);
		},
	});
}

/** The main agent asks in the chat, the refiner has nobody to ask. What a round asks is told at its end. */
function passOnQuestion(number: number, body: string): void {
	if (!hasQuestion(body)) changeQueue(queueFile, (queue) => questionAnswered(queue, number));
	else if (isRefiner() && !process.env.TICKET_ROUND) tell("refining", questionText(number), [number]);
}

const Waits = Type.Array(Type.Object({ number: Type.Integer(), part: Type.String({ minLength: 1 }) }));

/** Refuses before anything changes. Gives what writes the reasons under the ticket, after it waits. */
function reasonsFor(number: number, waitsFor: Wait[], ctx: ExtensionContext): () => Promise<void> {
	refuse(wrongReasons(waitsFor));
	const session = `\`${ctx.sessionManager.getSessionId()}\``;
	const reasons = waitsFor.map((other) => ({ step: waits(other.number, other.part, session), once: `waits for #${other.number}` }));
	refuse(reasons.map(({ step }) => wrongComment(step)).find(Boolean));
	return async () => {
		for (const { step, once } of reasons) await addReason(number, step, once);
	};
}

function refiningTools(pi: ExtensionAPI): void {
	readingTools(pi);
	placingTools(pi);

	pi.registerTool({
		name: "ticket_new",
		label: "New ticket",
		description: "Make a ticket. It lands in Ideas, or in Backlog when the user says that we want it, but not now. The title is at most 72 characters. The text is at most 300 words: what was found, how it was measured and what came out, or what the user said about it.",
		promptSnippet: "Make a ticket in Ideas or Backlog",
		parameters: Type.Object({ title: Type.String(), type: StringEnum(["Feature", "Bug", "Task"] as const), text: Type.String(), column: StringEnum(FOR_LATER) }),
		async execute(_id, { title, type, text, column }) {
			refuse(wrongNew(title, text));
			await checkAccount();
			return answer(`#${await newTicket(title.trim(), type, text.trim(), column)} is in ${column}.`);
		},
	});

	pi.registerTool({
		name: "ticket_refine",
		label: "Refine a ticket",
		description: `Write the text of a ticket and move it to Refined, where the user reads it. Every part is required. Write None when there is nothing to say, but not where it says never None. The parts of a Feature or a Task: ${explain(ticketTemplate("Task"))} The parts of a Bug: ${explain(ticketTemplate("Bug"))} The parts of a ticket that has tickets under it, of any type: ${explain(featureTemplate())} Put the tickets under it before you write it. The text replaces the old one, so keep what was measured. Read the ticket first and put what matters in its comments in the text, builders and reviewers only get the text. waits_for has every ticket that must be built first, empty when there are none. Each one has a part: what is needed from it. It is written under the ticket, once for each. part_of is the number of the feature that the ticket belongs to, leaving it out takes the ticket out of its feature. The label tools is for .pi and WORKFLOW.md. difficulty chooses who builds it. ${DIFFICULTIES}`,
		promptSnippet: "Write a ticket for the user to read",
		parameters: Type.Object({ number: Type.Integer(), label: StringEnum(LABELS), difficulty: difficultyType(), parts: Parts, waits_for: Waits, part_of: Type.Optional(Type.Integer()) }),
		async execute(_id, { number, label, difficulty, parts, waits_for, part_of }, _signal, _onUpdate, ctx) {
			const { type, isFeature, status } = await readTicket(number);
			refuse(wrongToRewrite(number, status));
			const template = isFeature ? featureTemplate() : ticketTemplate(type);
			const others = waits_for.map((other) => other.number);
			refuse(wrongParts(template, parts) ?? wrongOrder(number, others, part_of, await openTickets()));
			const writeReasons = reasonsFor(number, waits_for, ctx);
			await checkAccount();
			workOn(number);
			const body = fill(template, parts);
			await writeTicket(number, body, label, difficulty, others, part_of);
			await writeReasons();
			passOnQuestion(number, body);
			heardInChat(number);
			return answer(`#${number} is in Refined.`);
		},
	});

	pi.registerTool({
		name: "ticket_text",
		label: "Change the text of a ticket",
		description: "Change only the text of a ticket, such as for a comment of the user. text replaces all of it, so keep what does not change, with the headings when it has them. The column stays, but what is in Approved goes back to Refined. A ticket in Building, Checking, Review or Stopped keeps its text.",
		promptSnippet: "Change only the text of a ticket",
		parameters: Type.Object({ number: Type.Integer(), text: Type.String() }),
		async execute(_id, { number, text }) {
			const { type, isFeature, status, body } = await readTicket(number);
			refuse(wrongToRewrite(number, status) ?? wrongText(isFeature ? featureTemplate() : ticketTemplate(type), body, text.trim()));
			await checkAccount();
			workOn(number);
			const column = await rewrite(number, status, text.trim(), { move, write: writeBody });
			passOnQuestion(number, text);
			if (column === "Refined") heardInChat(number);
			return answer(`The text of #${number} is changed, it is in ${column}.${column === status ? "" : " Say in your answer that the user has to approve it again."}`);
		},
	});

	pi.registerTool({
		name: "ticket_answer",
		label: "Answer under a ticket",
		description: "Put your answer to a comment of the user under the ticket, for someone who does not read code. At most 300 words. Your name comes above it by itself.",
		promptSnippet: "Answer the user under a ticket",
		parameters: Type.Object({ number: Type.Integer(), text: Type.String() }),
		async execute(_id, { number, text }) {
			refuse(wrongReply(text));
			await checkAccount();
			await say(number, ownProfile(), text);
			return answer(`Your answer is under #${number}.`);
		},
	});
}

/** What the refiner and the planner both change without the text. */
function placingTools(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_difficulty",
		label: "Change the difficulty of a ticket",
		description: `Change only the difficulty of a ticket, which chooses who builds it. The text and the column stay. ${DIFFICULTIES}`,
		promptSnippet: "Change the difficulty of a ticket",
		parameters: Type.Object({ number: Type.Integer(), difficulty: difficultyType() }),
		async execute(_id, { number, difficulty }) {
			if (worksByItself()) refuse(wrongToPlan(number, await openTickets()));
			await checkAccount();
			await setDifficulty(number, difficulty);
			return answer(`#${number} is ${difficulty}.`);
		},
	});

	pi.registerTool({
		name: "ticket_feature",
		label: "Put a ticket in a feature",
		description: "Put a refined ticket under a feature, the ticket with the number part_of. Leaving part_of out takes it out of its feature. The text and the column of the ticket stay. A ticket under a feature can not have tickets under it.",
		promptSnippet: "Put a ticket under a feature, or take it out",
		parameters: Type.Object({ number: Type.Integer(), part_of: Type.Optional(Type.Integer()) }),
		async execute(_id, { number, part_of }) {
			const tickets = await openTickets();
			const { blockers } = await readTicket(number);
			refuse((worksByItself() ? wrongToPlan(number, tickets) : undefined) ?? wrongOrder(number, blockers, part_of, tickets));
			await checkAccount();
			await putUnder(number, part_of);
			return answer(part_of === undefined ? `#${number} is in no feature.` : `#${number} is under #${part_of}.`);
		},
	});
}

function orderTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_place",
		label: "Order a column of the board",
		description: "Put tickets of one column of the board in this order, from the top of the column. What you leave out stays below them. The text and the column stay.",
		promptSnippet: "Set the order of tickets in their column",
		parameters: Type.Object({ numbers: Type.Array(Type.Integer()) }),
		async execute(_id, { numbers }) {
			const tickets = await openTickets();
			refuse((isKeeper() ? wrongToKeep(numbers, tickets) : undefined) ?? wrongPlace(numbers, tickets));
			await checkAccount();
			await placeInColumn(numbers);
			return answer(`In this order: ${numbers.map((number) => `#${number}`).join(", ")}.`);
		},
	});
}

/** Also when no window saw the ticket leave Next. */
async function sendToRefiner(number: number, text: string): Promise<void> {
	await putInNext(number, ownProfile(), text);
	changeQueue(queueFile, (queue) => addAgain(queue, number));
}

function planningTools(pi: ExtensionAPI): void {
	readingTools(pi);
	placingTools(pi);
	orderTool(pi);

	pi.registerTool({
		name: "ticket_new_feature",
		label: "Make a feature for tickets that belong together",
		description: "Make a feature for tickets that belong together and that no feature holds, and put them under it. The feature lands in Next, and a refiner gets it at the next look to write its text. The title is at most 72 characters. The text is at most 300 words: what the whole is for.",
		promptSnippet: "Make a new feature and put tickets under it",
		parameters: Type.Object({ title: Type.String(), text: Type.String(), tickets: Type.Array(Type.Integer(), { minItems: 2, uniqueItems: true }) }),
		async execute(_id, { title, text, tickets }) {
			refuse(wrongFeature(title, text, tickets, await openTickets()));
			await checkAccount();
			const feature = await newTicket(title.trim(), "Feature", text.trim(), "Ideas");
			for (const number of tickets) await putUnder(number, feature);
			// A refiner gets it at once, and has to find the tickets under it.
			await move(feature, "Next");
			return answer(`#${feature} is in Next, with ${tickets.map((number) => `#${number}`).join(", ")} under it.`);
		},
	});

	pi.registerTool({
		name: "ticket_waits",
		label: "Change what a ticket waits for",
		description: "Change only what a ticket waits for. waits_for is the full list of the tickets that must be built first: what you leave out is removed, empty removes all. part is why: the file or part that both change, or what is needed from that ticket. It is written under the ticket, once for each ticket that it waits for. The text and the column stay.",
		promptSnippet: "Change what a ticket waits for",
		parameters: Type.Object({ number: Type.Integer(), waits_for: Waits }),
		async execute(_id, { number, waits_for }, _signal, _onUpdate, ctx) {
			const others = waits_for.map((other) => other.number);
			refuse(wrongWaits(number, others, await openTickets()));
			const writeReasons = reasonsFor(number, waits_for, ctx);
			await checkAccount();
			await setWaits(number, others);
			await writeReasons();
			return answer(`The waits of #${number} are changed.`);
		},
	});

	pi.registerTool({
		name: "ticket_back",
		label: "Give a ticket back to the refiner",
		description: "Move a ticket that is not clear or too big back to Next. reason says what is wrong and what you propose, at most 300 words. A refiner gets it at the next look.",
		promptSnippet: "Give an unclear or too big ticket back to the refiner",
		parameters: Type.Object({ number: Type.Integer(), reason: Type.String() }),
		async execute(_id, { number, reason }) {
			refuse(wrongBack(number, reason, await openTickets()));
			await checkAccount();
			await sendToRefiner(number, `Back to the refiner: ${reason.trim()}`);
			return answer(`#${number} is in Next.`);
		},
	});

	pi.registerTool({
		name: "ticket_next",
		label: "Put a needed ticket in Next",
		description: "Move a ticket in Ideas or Backlog to Next, only when a ticket in Refined or Approved waits for it. Set that wait first. reason says why it is waited for, at most 300 words. It is written under the ticket, and a refiner gets it at the next look.",
		promptSnippet: "Put a ticket that another one waits for in Next",
		parameters: Type.Object({ number: Type.Integer(), reason: Type.String() }),
		async execute(_id, { number, reason }) {
			const tickets = await openTickets();
			refuse(wrongToNext(number, reason, tickets));
			await checkAccount();
			await sendToRefiner(number, neededText(number, reason, tickets));
			return answer(`#${number} is in Next.`);
		},
	});
}

function goOnTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_go_on",
		label: "Go on with a ticket that stopped",
		description: "Put the answer of the user under the text of a ticket that stopped, and let the work go on. The user does not have to approve it again. Only with what the user said.",
		promptSnippet: "Give the answer of the user to a ticket that stopped, and go on",
		parameters: Type.Object({ number: Type.Integer(), answer: Type.String() }),
		async execute(_id, { number, answer: said }) {
			const ticket = await readTicket(number);
			const step = goesOn(said, sessions(progressOf(number)));
			refuse(wrongAnswer(ticket, !!progressOf(number).problem, said) ?? wrongComment(step));
			await checkAccount();
			await writeBody(number, withAnswer(ticket.body, said));
			await move(number, "Approved");
			await addComment(number, step);
			return answer(`The answer is in #${number}, the work goes on by itself.`);
		},
	});
}

function approveTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_approve",
		label: "Approve a ticket for the user",
		description: "Move a ticket in Refined to Approved, only for a yes of the user to a brief that asked about it. sentence is copied exactly from the last message of the user, it is written under the ticket. The user may name the ticket in normal words, by its number or by its title. Only call it when exactly one ticket fits: when more fit, such as a bare yes to a brief with more tickets, ask which one and call nothing.",
		promptSnippet: "Approve a ticket that the user said yes to",
		parameters: Type.Object({ number: Type.Integer(), sentence: Type.String() }),
		async execute(_id, { number, sentence }, _signal, _onUpdate, ctx) {
			const ticket = await readTicket(number);
			await checkAccount();
			const session = `\`${ctx.sessionManager.getSessionId()}\``;
			await approveByYes(ticket, sentence, entriesOf(ctx), session, { move, comment: addComment });
			return answer(`#${number} "${ticket.title}" is approved. Tell the user that in one line, with the number, so that they can say no.`);
		},
	});
}

function closeTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_close",
		label: "Close a double ticket",
		description: "Close a ticket that is the same as another one. number is the one that is closed, same_as the one that stays. First put everything that was asked in the one that stays.",
		promptSnippet: "Close a ticket that is the same as another one",
		parameters: Type.Object({ number: Type.Integer(), same_as: Type.Integer() }),
		async execute(_id, { number, same_as }) {
			const tickets = await openTickets();
			refuse((isKeeper() ? wrongToKeep([number], tickets) : undefined) ?? wrongClose(number, same_as, tickets));
			await checkAccount();
			await closeAsSame(number, same_as, ownProfile());
			return answer(`#${number} is closed.`);
		},
	});
}

function lessonTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_lesson",
		label: "Propose a lesson",
		description: "Make a ticket in Ideas that proposes a linter or a rule for a mistake that came back, or to remove a rule. pitfall is its name, or new. lines is only for new: the numbers of the lines of the log that are the same mistake. title is at most 72 characters, text at most 300 words: what should change, and in which skill or linter. The mistakes are put under the text by themselves.",
		promptSnippet: "Propose a linter or a rule for a mistake that came back, or to remove a rule",
		parameters: Type.Object({ pitfall: Type.String(), lines: Type.Optional(Type.Array(Type.Integer())), title: Type.String(), text: Type.String() }),
		async execute(_id, { title, text, ...lesson }) {
			const log = readLog(progressLog);
			const open = (await openTickets()).map((ticket) => ticket.number);
			refuse(wrongNew(title, text) ?? wrongLesson(log, readPitfalls(root), open, lesson, lessonLimits(root).after));
			await checkAccount();
			const mistakes = mistakesOf(log, lesson);
			const examples = mistakes.length ? `\n\nThe mistake:\n${mistakes.map((line) => `- ${mistakeText(line)}`).join("\n")}` : "";
			const number = await newTicket(title.trim(), "Task", `${text.trim()}${examples}`, "Ideas");
			addProposal(progressLog, number, ownProfile(), title.trim(), lesson.pitfall, mistakes.map((line) => line.number));
			const { body } = await readTicket(number);
			changeQueue(queueFile, (queue) => rememberLookedAt(queue, number, body));
			return answer(`#${number} is in Ideas.`);
		},
	});
}

/** What the keeper may do. Nothing here moves a ticket to another column. */
function keepingTools(pi: ExtensionAPI): void {
	readingTools(pi);
	orderTool(pi);
	closeTool(pi);
	lessonTool(pi);

	pi.registerTool({
		name: "ticket_text",
		label: "Write the text of a ticket",
		description: "Write a clearer text for a ticket in Ideas or Backlog, or the text of two tickets that become one. The text replaces the old one, so keep everything that was asked and measured, and the own words of the user. The title and the column stay.",
		promptSnippet: "Make the text of a ticket in Ideas or Backlog clearer",
		parameters: Type.Object({ number: Type.Integer(), text: Type.String() }),
		async execute(_id, { number, text }) {
			refuse(wrongToKeep([number], await openTickets()) ?? wrongKeptText(text));
			await checkAccount();
			await writeBody(number, text.trim());
			// What GitHub made of it, so that its own change is not new to the keeper.
			const { body } = await readTicket(number);
			changeQueue(queueFile, (queue) => rememberLookedAt(queue, number, body));
			return answer(`The text of #${number} is changed.`);
		},
	});

	pi.registerTool({
		name: "ticket_propose",
		label: "Propose something to the user",
		description: "Propose to the user that a ticket in Ideas or Backlog goes to Next, or away. It changes nothing: the user decides. reason is one reason, in one paragraph of at most 280 characters, for someone who does not read code.",
		promptSnippet: "Propose to the user what goes to Next, or away",
		parameters: Type.Object({ number: Type.Integer(), to: StringEnum(PLACES_TO_PROPOSE), reason: Type.String() }),
		async execute(_id, { number, to, reason }) {
			const tickets = await openTickets();
			refuse(wrongToKeep([number], tickets) ?? wrongUpdate(reason));
			const { title } = tickets.find((ticket) => ticket.number === number)!;
			const proposes = { to, reason: reason.trim() };
			tell("proposal", proposalText(number, title, proposes), [number], { proposes });
			return answer(`The proposal for #${number} waits for the user.`);
		},
	});
}

function tidyTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_tidy",
		label: "Let the keeper tidy Ideas and Backlog",
		description: "Only when the user asks for it: start a round of the keeper, who looks through all of Ideas and Backlog. Its proposals come by themselves, through the queue.",
		promptSnippet: "Start a round of the keeper when the user asks for it",
		parameters: Type.Object({}),
		async execute() {
			const tickets = await openTickets();
			const when = { isRunning: isTaken(keepLock), isAsked: true };
			if (!changeQueue(queueFile, (queue) => startKeeping(queue, tickets, keeperLimits(root), when))) throw new Error("The keeper can not start now: it has a round already.");
			startScript("keep");
			return answer("The keeper looks through Ideas and Backlog. Its proposals come by themselves.");
		},
	});
}

const toTell = (item: Item) =>
	item.kind === "standstill"
		? withTickets(item)
		: `From the queue, ${item.id}: ${withTickets(item)}\nThis is the only thing now. When it is finished, or has to wait, say so with ticket_finish.`;

const logSaid = ({ id, kind, text, tickets }: Pick<Item, "kind" | "text" | "tickets"> & { id?: number }, said: string, back: boolean) =>
	fs.appendFileSync(saidLog, `${JSON.stringify({ at: new Date().toISOString(), id, kind, tickets, text, said, back })}\n`);

/** What the host puts in Refined it wrote with the user, so that no brief is missing. */
function heardInChat(number: number): void {
	if (!isRefiner()) logSaid({ kind: "approve", text: `#${number} is in Refined.`, tickets: [number] }, "Written with the user in the chat.", false);
}

function queueTools(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "ticket_queue",
		label: "What waits for the user",
		description: "What waits for the user, the most important first. With take, the number of one in the queue, when the user wants that one first: what is open goes back.",
		promptSnippet: "See what waits for the user, or take something first",
		parameters: Type.Object({ take: Type.Optional(Type.Integer()) }),
		async execute(_id, { take }, _signal, _onUpdate, ctx) {
			if (take === undefined) return answer(listQueue(readQueue(queueFile)));
			const here = { window: process.pid, session: ctx.sessionManager.getSessionId() };
			const item = changeQueue(queueFile, (queue) => takeFirst(queue, take, here));
			if (!item) throw new Error(`There is no ${take} in the queue.`);
			return answer(toTell(item));
		},
	});

	pi.registerTool({
		name: "ticket_finish",
		label: "Finish what is open",
		description: "End what came from the queue, so that the next one can come. said is what the user said about it, or why it waits, it is written in the log. back is true when it goes back in the queue. A comment of the user first needs its answer under the ticket.",
		promptSnippet: "Finish what came from the queue, or put it back",
		parameters: Type.Object({ said: Type.String(), back: Type.Boolean() }),
		async execute(_id, { said, back }, _signal, _onUpdate, ctx) {
			const { open } = readQueue(queueFile);
			if (open?.comment && open.session === ctx.sessionManager.getSessionId() && !back) {
				const [number] = open.tickets;
				const { comments } = await readTicket(number);
				if (!isAnswered(comments, open.comment, project.agent)) throw new Error(`The comment under #${number} has no answer there yet. Give it with ticket_answer.`);
			}
			const item = changeQueue(queueFile, (queue) => finish(queue, ctx.sessionManager.getSessionId(), back, Date.now()));
			if (!item) throw new Error("Nothing is open in this session.");
			logSaid(item, said, back);
			return answer(back ? `${item.id} is back in the queue.` : `${item.id} is finished.`);
		},
	});
}

async function openSession(name: string, ctx: ExtensionCommandContext): Promise<void> {
	const session = (await SessionManager.listAll()).find((session) => session.id === name);
	if (session) await ctx.switchSession(session.path);
	else ctx.ui.notify(`There is no session ${name}`, "error");
}

function userCommand(pi: ExtensionAPI): void {
	pi.registerCommand("ticket", {
		description: "See the tickets, read, approve, or open a session",
		handler: async (_args, ctx) => {
			const tickets = await openTickets();
			const choice = await ctx.ui.select("Tickets", tickets.map((ticket) => line(ticket, project.agent)));
			if (!choice) return;
			const number = Number(choice.match(/^#(\d+)/)![1]);
			const ticket = await readTicket(number);
			const actions = ["Read", "Approve", "Open the session of the builder", "Open the session of the reviewer"];
			switch (await ctx.ui.select(`#${number} ${ticket.title}`, actions)) {
				case "Read":
					await ctx.ui.editor(`#${number} ${ticket.title}`, ticket.body);
					break;
				case "Approve":
					await move(number, "Approved");
					ctx.ui.notify(`#${number} is approved`, "info");
					break;
				case "Open the session of the builder":
					await openSession(progressOf(number).build ?? `${number}-build`, ctx);
					break;
				case "Open the session of the reviewer":
					await openSession(progressOf(number).review ?? `${number}-review`, ctx);
			}
		},
	});
}

function messages(pi: ExtensionAPI, reloadIfNewer: (ctx: ExtensionContext) => Promise<void>): void {
	let watcher: fs.FSWatcher | undefined;
	let clock: NodeJS.Timeout | undefined;
	let lookForBriefs = () => {};
	let untold: News[] = [];
	let written = 0;
	const textOf = (news: News[]) => news.map(({ text }) => text).join("\n");
	const talked = () => {
		// Every key comes here, the file does not have to know each one.
		if (Date.now() - written < 1000) return;
		written = Date.now();
		changeQueue(queueFile, (queue) => (queue.talked = { at: written, window: process.pid }));
	};
	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		fs.mkdirSync(logs, { recursive: true });
		const opened = Date.now();
		const takeNews = (): News[] => {
			// An empty file is still being written.
			if (!fs.statSync(signal, { throwIfNoEntry: false })?.size) return [];
			const taken = `${signal}.${process.pid}`;
			try {
				fs.renameSync(signal, taken);
			} catch {
				// Another window of pi was first.
				return [];
			}
			const lines = fs.readFileSync(taken, "utf8").split("\n").filter(Boolean);
			fs.rmSync(taken);
			return lines.map(readNews);
		};
		const tell = (news: News[]) => {
			if (!news.length) return;
			untold.push(...news);
			// A new line replaces the last one on the screen, so it has everything.
			ctx.ui.notify(textOf(untold), "info");
		};
		const passOn = (news: News[]) => {
			if (!news.length) return;
			tell(news.filter((one) => one.kind === "merged"));
			changeQueue(queueFile, (queue) => news.forEach((one) => put(queue, one, Date.now())));
		};
		const offerNext = () => {
			if (!watcher) return;
			const here = { window: process.pid, session: ctx.sessionManager.getSessionId() };
			const moment = { ...here, ...queueTimes(root), now: Date.now(), opened, idle: ctx.isIdle(), isAlive };
			const item = changeQueue(queueFile, (queue) => offer(queue, moment));
			if (item) pi.sendMessage({ customType: "tickets", content: toTell(item), display: true }, { triggerTurn: true, deliverAs: "followUp" });
		};
		const hasProblem = (number: number) => !!progressOf(number).problem;
		const showBriefs = (tickets: Awaited<ReturnType<typeof openTickets>>, asked: number) => {
			const facts = { tickets, questionOf: (number: number) => progressOf(number).question, words: briefWords(root) };
			const moment = { window: process.pid, idle: ctx.isIdle(), isAlive, asked, keeperRuns: isTaken(keepLock), pullRequest: readPullRequest(pullRequestFile) };
			for (const { text, items, forHost, asked: details } of briefsOf(changeQueue(queueFile, (queue) => takeForBriefs(queue, tickets, hasProblem, moment)), facts)) {
				// Without a turn, so that the host knows it and does not answer.
				pi.sendMessage({ customType: "tickets", content: text, display: true, details });
				if (forHost) pi.sendMessage({ customType: "tickets", content: forHost, display: false });
				for (const item of items) logSaid(item, "Shown to the user in a brief.", false);
			}
		};
		const look = async () => {
			const asked = Date.now();
			const tickets = await waitingTickets();
			const all = await openTickets();
			if (!watcher) return;
			changeQueue(queueFile, (queue) => {
				settle(queue, all, hasProblem, asked);
				putRefused(queue, refused(tickets, project.agent), Date.now());
				startRound(queue, toRefine(tickets), isAlive, (numbers) => startScript("refine", numbers).pid!);
			});
			showBriefs(all, asked);
			const when = { isRunning: isTaken(keepLock), isAsked: false };
			if (changeQueue(queueFile, (queue) => startKeeping(queue, all, keeperLimits(root), when))) startScript("keep");
			for (const number of toApprove(all)) await move(number, "Approved");
			// The feature leaves Approved, so what is refined later is not approved with it.
			for (const number of approvedFeatures(all)) await move(number, "Building");
			if (isTaken(lock)) return;
			if (!hasWorkForChain(tickets, all, project.agent)) return;
			await checkAccount();
			await fetchOrigin();
			startScript("chain");
		};
		const lookForComments = async () => {
			const openNumbers = async () => {
				await checkAccount();
				return (await openTickets()).map(({ number }) => number);
			};
			await takeComments(commentsFile, project.agent, new Date().toISOString(), { writtenSince, openNumbers, see: giveEyes });
			if (!watcher) return;
			const comments = readComments(commentsFile);
			const queue = readQueue(queueFile);
			if ((toSort(comments).length && !isTaken(sortLock)) || toRefineFor(comments).some(({ number }) => !refinerOf(queue, number, isAlive))) startScript("talk");
		};
		/** The same problem is told once. */
		const tellProblem = (work: () => Promise<void>) => {
			let last = "";
			return () =>
				work()
					.then(() => (last = ""))
					.catch((error) => {
						if (watcher && error.message !== last) ctx.ui.notify(`Tickets: ${error.message}`, "error");
						last = error.message;
					});
		};
		const lookAtBoard = tellProblem(() => look().finally(offerNext).then(moveRefused));
		// A fresh look, so that what is solved by now is not shown.
		lookForBriefs = () => {
			if (readQueue(queueFile).items.some(isForBrief)) lookAtBoard();
		};
		const lookAtComments = tellProblem(lookForComments);
		const lookAtTools = tellProblem(() => reloadIfNewer(ctx));
		const ended = (script: "watch" | "to-main", problem: string) =>
			tellProblem(
				() =>
					new Promise((done, failed) => {
						startScript(script).on("exit", (code) => (code ? failed(new Error(`${problem} failed, see ${script}.log.`)) : done()));
					}),
			);
		const watch = ended("watch", "The look for what stands still");
		const bringToMain = ended("to-main", "Bringing dev to main");
		const lookAgain = () => {
			lookAtTools();
			lookAtBoard();
			lookAtComments();
			watch();
			bringToMain();
		};
		watcher = fs.watch(logs, (_kind, name) => {
			if (name !== path.basename(signal)) return;
			const news = takeNews();
			passOn(news);
			if (news.length) lookForBriefs();
		});
		ctx.ui.onTerminalInput(() => {
			talked();
			return undefined;
		});
		passOn(takeNews());
		clock = setInterval(lookAgain, LOOK_AT_BOARD);
		lookAgain();
		tidy()
			.then((merged) => merged.length && tell([{ kind: "merged", text: `Cleaned up ${merged.map((number) => `#${number}`).join(", ")}` }]))
			.catch((error) => ctx.ui.notify(`Tickets: ${error.message}`, "error"));
	});
	pi.on("input", async (event, ctx) => {
		if (ctx.hasUI && event.source !== "extension") talked();
	});
	pi.on("agent_settled", async () => lookForBriefs());
	pi.on("before_agent_start", async () => {
		if (!untold.length) return;
		const content = `Tickets: ${textOf(untold)}`;
		untold = [];
		return { message: { customType: "tickets", content, display: false } };
	});
	pi.on("session_shutdown", async () => {
		watcher?.close();
		watcher = undefined;
		clearInterval(clock);
		// The agent of the next session still has to hear it.
		if (untold.length) fs.appendFileSync(signal, untold.map((news) => `${JSON.stringify(news)}\n`).join(""));
		untold = [];
	});
}

const openAtStart = (pi: ExtensionAPI, profile: string, ticket?: number) =>
	giveAtStart(pi, progressLog, () => readNamedProfile(root, profile).startsWith, ticket);

export default function (pi: ExtensionAPI) {
	// Only the agents that the ticket tools start have a role, the session of the user has none.
	if (process.env.TICKET_ROLE) {
		stopCommands(pi);
		followSession(pi);
		openAtStart(pi, process.env.TICKET_PROFILE!, Number(process.env.TICKET) || undefined);
	}
	if (process.env.TICKET_ROLE === "research") {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		return handoverTool(pi, process.env.RESEARCH_HANDOVER!);
	}
	if (process.env.TICKET_ROLE === "refine") {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		refiningTools(pi);
		closeTool(pi);
		logTools(pi);
		researchTool(pi);
		return;
	}
	if (process.env.TICKET_ROLE === "check") {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		return checkTool(pi);
	}
	if (process.env.TICKET_ROLE === "plan") {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		return planningTools(pi);
	}
	if (process.env.TICKET_ROLE === "keep") {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		return keepingTools(pi);
	}
	const number = Number(process.env.TICKET);
	if (number) {
		checkTools(pi, process.env.TICKET_TOOLS?.split(",") ?? []);
		foundTool(pi, number);
		logTools(pi);
		researchTool(pi);
		if (process.env.TICKET_ROLE === "build") {
			questionTool(pi, number);
			return updateTool(pi, number);
		}
		return resultTool(pi, number);
	}
	// The session of a builder opens in its worktree, and what is built there can be broken.
	if (path.dirname(root) === trees) return;
	startHost(pi, readNamedProfile(root, "host"), process.argv, () => {
		followSession(pi);
		openAtStart(pi, "host");
		refiningTools(pi);
		goOnTool(pi);
		approveTool(pi);
		logTools(pi);
		const isResearching = researchTool(pi);
		userCommand(pi);
		queueTools(pi);
		tidyTool(pi);
		giveLiveList(pi);
		messages(pi, reloadWhenNewer(pi, root, isResearching));
	});
}
