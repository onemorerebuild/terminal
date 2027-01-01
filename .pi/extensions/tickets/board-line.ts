// The line of each ticket on the board: who works on it, what it waits for, or what the user has to do.
import { hasQuestion, isForLater, isInDev, type Ticket, waitsForFirst, whyNotBuilt } from "./rules.ts";
import { refinerOf } from "./refiners.ts";
import { type Facts, runningOf, type TimedStep } from "./standstill.ts";

/** `line` is what the board says now, a ticket without a `card` is not on the board. */
export type CardTicket = Ticket & { body: string; card?: string; line?: string };
export type LineFacts = Omit<Facts, "tickets"> & { tickets: CardTicket[] };
export type CardLine = { card: string; line: string };

const WORKS: Record<TimedStep, string> = { build: "Builder works on it", review: "Reviewer works on it", CI: "CI tests it", refine: "Refiner works on it" };

const working = (step: TimedStep, since: number) => `${WORKS[step]} since ${new Date(since).toTimeString().slice(0, 5)}`;
const NO_ROOM = "Waits until the computer has less to do";

const forUser = (what: string) => `You: ${what}`;

export const isAtWork = (line: string) => Object.values(WORKS).some((works) => line.startsWith(works));
export const isForUser = (line: string) => line.startsWith(forUser(""));

/** Nothing while it collides, then it waits for the ticket that brings main into dev. */
function reviewLine({ pullRequest }: LineFacts): string | undefined {
	if (pullRequest?.state === "checks") return working("CI", pullRequest.since);
	if (pullRequest?.state === "failed") return forUser("say in the chat how it goes on");
	if (pullRequest?.state !== "collides") return forUser("merge its pull request");
}

/** What the ticket says by itself, without looking at what it waits for. */
function ownLine(facts: LineFacts, ticket: CardTicket): string | undefined {
	const { number, status } = ticket;
	const running = runningOf(facts, number);
	if (running) return running.waits ? NO_ROOM : working(running.step, running.since);
	if (isForLater(ticket)) return forUser("move it to Next");
	if (status === "Next") {
		const refiner = refinerOf(facts.queue, number, facts.isAlive);
		if (!refiner) return "Waits for a refiner";
		return refiner.since === undefined ? NO_ROOM : working("refine", refiner.since);
	}
	if (status === "Refined") return forUser(hasQuestion(ticket.body) ? "answer its question" : "approve it");
	if (status === "Stopped") return forUser(facts.progressOf(number).question ? "answer its question" : "say in the chat how it goes on");
	if (status === "Review") return reviewLine(facts);
	if (status === "Done") return "It is on main";
	const why = status === "Approved" && !ticket.isFeature ? whyNotBuilt(ticket, facts.us) : undefined;
	if (why) return forUser(`it is not built, ${why}`);
}

/** What is in dev waits for the pull request to main, and that one for the merge of the open one. A feature waits for its tickets. */
function waitsOn({ tickets }: LineFacts, ticket: CardTicket): CardTicket[] {
	if (ticket.status === "Review") return tickets.filter(({ bringsMain }) => bringsMain);
	const first = ticket.isFeature ? tickets.filter((other) => other.feature === ticket.number).map(({ number }) => number) : waitsForFirst(ticket);
	const notInDev = tickets.filter(({ number }) => first.includes(number) && !isInDev(number, tickets));
	const isAllInDev = (ticket.built && !ticket.bringsMain) || (ticket.isFeature && !notInDev.length);
	return isAllInDev ? tickets.filter(({ status }) => status === "Review") : notInDev;
}

function withoutWait({ built, bringsMain, isFeature, status }: CardTicket): string {
	if ((built && !bringsMain) || isFeature) return "In dev, waits for its pull request to main";
	return status === "Approved" ? "Waits for a builder" : "Nothing works on it";
}

/** The last ticket of the chain of waits, and why that one stands still. A chain that needs the user goes first. */
function endOfChain(facts: LineFacts, ticket: CardTicket, before: number[] = []): { number: number; why: string } {
	const own = ownLine(facts, ticket);
	if (own) return { number: ticket.number, why: own };
	const seen = [...before, ticket.number];
	// The board of GitHub lets two tickets wait for each other.
	const ends = waitsOn(facts, ticket).filter(({ number }) => !seen.includes(number)).map((other) => endOfChain(facts, other, seen));
	return ends.find(({ why }) => isForUser(why)) ?? ends[0] ?? { number: ticket.number, why: withoutWait(ticket) };
}

export function boardLine(facts: LineFacts, ticket: CardTicket): string {
	if (isForLater(ticket)) return "";
	const { number, why } = endOfChain(facts, ticket);
	return number === ticket.number ? why : `Waits for #${number}: ${why}`;
}

/** Only what the board does not say yet. */
export const changedLines = (facts: LineFacts): CardLine[] =>
	facts.tickets.flatMap((ticket) => {
		const line = boardLine(facts, ticket);
		return ticket.card && line !== (ticket.line ?? "") ? [{ card: ticket.card, line }] : [];
	});
