// What needs the user waits here, one thing at a time, for all windows of pi.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { take } from "./github.ts";
import type { OpenPullRequest } from "./pull-request.ts";
import { isForLater, KINDS, type News, type Ticket, type WaitingKind } from "./rules.ts";
import { waitsForUser } from "./standstill.ts";

export type Item = News & { id: number; kind: WaitingKind; tickets: number[]; since: number; waitsSince: number };
export type Window = { window: number; session: string };
export type Queue = {
	items: Item[];
	open?: Item & Window;
	lastId: number;
	/** Put back just now, so the next one goes first. */
	putBack?: number;
	talked?: { at: number; window: number };
	inNext: number[];
	/** When the last ticket was added to Next. */
	addedAt: number;
	/** The tickets in Next that a round of refining had. */
	given: number[];
	/** The reasons why tickets are not built that are told already. */
	refused: string[];
	/** The text that the keeper saw of each ticket, as a mark. */
	lookedAt: Record<number, string>;
	/** What was not looked at when the last round of the keeper started, with the same marks. */
	givenToKeeper: Record<number, string>;
};

const empty = (): Queue => ({ items: [], lastId: 0, inNext: [], addedAt: 0, given: [], refused: [], lookedAt: {}, givenToKeeper: {} });

export const inOrder = (items: Item[]) =>
	[...items].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.since - b.since || a.id - b.id);

export function put(queue: Queue, { kind, text, tickets = [], ...more }: News, now: number): void {
	// What is open can happen again after it was talked about, so that one does not count.
	if (kind === "merged") return;
	const same = queue.items.find((item) => item.kind === kind && item.text === text);
	if (same) return void (same.tickets = [...new Set([...same.tickets, ...tickets])]);
	queue.items.push({ id: ++queue.lastId, kind, text, tickets, since: now, waitsSince: now, ...more });
}

/** Gives all of Next when a round of refining has to start now. What no round had yet starts one, once. */
export function startRound(queue: Queue, inNext: number[], now: number, afterMinutes: number, isRunning: boolean): number[] | undefined {
	if (inNext.some((number) => !queue.inNext.includes(number))) queue.addedAt = now;
	queue.inNext = inNext;
	queue.given = queue.given.filter((number) => inNext.includes(number));
	const hasNew = inNext.some((number) => !queue.given.includes(number));
	if (isRunning || !hasNew || now - queue.addedAt < afterMinutes * 60_000) return;
	queue.given = inNext;
	return inNext;
}

/** A ticket that goes back to Next is new there, also when no window saw it leave. */
export function addAgain(queue: Queue, number: number): void {
	queue.inNext = queue.inNext.filter((other) => other !== number);
	queue.given = queue.given.filter((other) => other !== number);
}

const markOf = (body: string) => createHash("sha256").update(body).digest("hex").slice(0, 16);

export function rememberLookedAt(queue: Queue, number: number, body: string): void {
	queue.lookedAt[number] = markOf(body);
}

type Kept = Pick<Ticket, "number" | "status"> & { body: string };

/** A text that changed is new again. */
const notLookedAt = (queue: Queue, tickets: Kept[]) => tickets.filter((ticket) => isForLater(ticket) && queue.lookedAt[ticket.number] !== markOf(ticket.body));

const AHEAD = ["Next", "Refined", "Approved"];

export type KeeperLimits = { nearlyEmpty: number; notLookedAt: number };

/** Tells if a round of the keeper has to start now. What a round had already does not start one again by itself. */
export function startKeeping(queue: Queue, tickets: Kept[], limits: KeeperLimits, { isRunning, isAsked }: { isRunning: boolean; isAsked: boolean }): boolean {
	const unseen = notLookedAt(queue, tickets);
	const hasNew = unseen.some(({ number, body }) => queue.givenToKeeper[number] !== markOf(body));
	const ahead = tickets.filter(({ status }) => AHEAD.includes(status));
	const isDue = hasNew && (ahead.length < limits.nearlyEmpty || unseen.length > limits.notLookedAt);
	if (isRunning || !(isAsked || isDue)) return false;
	queue.givenToKeeper = Object.fromEntries(unseen.map(({ number, body }) => [number, markOf(body)]));
	return true;
}

/** What a round passed over. What someone else added or changed meanwhile is for the next one. */
export function passedOver(queue: Queue, before: Kept[], after: Kept[]): number[] {
	const isSame = (ticket: Kept) => before.some((old) => old.number === ticket.number && old.body === ticket.body);
	return notLookedAt(queue, after).filter(isSame).map(({ number }) => number);
}

export function putRefused(queue: Queue, refused: { number: number; text: string }[], now: number): void {
	for (const { number, text } of refused.filter(({ text }) => !queue.refused.includes(text)))
		put(queue, { kind: "refused", text, tickets: [number] }, now);
	queue.refused = refused.map(({ text }) => text);
	queue.items = queue.items.filter(({ kind, text }) => kind !== "refused" || queue.refused.includes(text));
}

function close(queue: Queue): Item | undefined {
	if (!queue.open) return;
	const { window: _window, session: _session, ...item } = queue.open;
	queue.open = undefined;
	queue.items.push(item);
	return item;
}

function openItem(queue: Queue, item: Item, here: Window): Item {
	queue.items = queue.items.filter((other) => other.id !== item.id);
	queue.open = { ...item, ...here };
	queue.putBack = undefined;
	return item;
}

/** What is open in a window that is gone goes back, unless its session goes on here. */
function release(queue: Queue, here: Window, isAlive: (window: number) => boolean): void {
	const { open } = queue;
	if (!open || (open.window !== here.window && isAlive(open.window))) return;
	if (open.session === here.session) open.window = here.window;
	else close(queue);
}

export type Moment = Window & {
	now: number;
	/** When this window opened. */
	opened: number;
	idle: boolean;
	isAlive: (window: number) => boolean;
	quietMinutes: number;
	interruptAfterMinutes: number;
};

/** What a script tells, without the host. */
export const isForBrief = ({ kind, tickets, comment, link, proposes }: Item) =>
	!!tickets.length && !comment && (kind === "question" || kind === "refining" || kind === "approve" || !!link || !!proposes);

const talksElsewhere = ({ talked }: Queue, { window, isAlive }: Pick<Moment, "window" | "isAlive">) => !!talked && talked.window !== window && isAlive(talked.window);

export type BriefMoment = Pick<Moment, "window" | "idle" | "isAlive"> & { /** When `all` was asked for. */ asked: number; keeperRuns: boolean; pullRequest?: Pick<OpenPullRequest, "state"> };

/** Takes what the user reads in this window now, each with only the tickets that still wait. */
export function takeForBriefs(queue: Queue, all: Ticket[], hasProblem: (number: number) => boolean, moment: BriefMoment): Item[] {
	if (!moment.idle || talksElsewhere(queue, moment)) return [];
	// What was shown still waits, until the user did it.
	const nothingElseWaits = !queue.open && queue.items.every(({ proposes }) => proposes) && !all.some((ticket) => waitsForUser(ticket, moment.pullRequest));
	const taken = queue.items.filter((item) => isForBrief(item) && item.since <= moment.asked && (!item.proposes || (nothingElseWaits && !moment.keeperRuns)));
	queue.items = queue.items.filter((item) => !taken.includes(item));
	const stillWaiting = ({ kind, tickets }: Item) => tickets.filter((number) => stillWaits(kind, all.find((ticket) => ticket.number === number), hasProblem));
	return inOrder(taken).map((item) => ({ ...item, tickets: stillWaiting(item) })).filter(({ tickets }) => tickets.length);
}

/** Gives what this window has to tell the host now, and opens it. */
export function offer(queue: Queue, moment: Moment): Item | undefined {
	const { window, session, now, opened, idle, isAlive, quietMinutes, interruptAfterMinutes } = moment;
	release(queue, { window, session }, isAlive);
	const { talked } = queue;
	if (talksElsewhere(queue, moment)) return;
	// The host solves this itself, so it does not wait for quiet or for what is open.
	const standstill = inOrder(queue.items).find((item) => item.kind === "standstill");
	if (standstill) {
		queue.items = queue.items.filter((item) => item !== standstill);
		return standstill;
	}
	if (queue.open) return;
	const isQuiet = idle && now - Math.max(opened, talked?.at ?? 0) >= quietMinutes * 60_000;
	const waiting = inOrder(queue.items).filter((item) => !isForBrief(item)).filter((item) => isQuiet || (item.kind === "stopped" && now - item.waitsSince > interruptAfterMinutes * 60_000));
	const item = waiting.find((item) => item.id !== queue.putBack) ?? waiting[0];
	return item && openItem(queue, item, { window, session });
}

/** Ends what is open in this session, and gives it. */
export function finish(queue: Queue, session: string, back: boolean, now: number): Item | undefined {
	if (queue.open?.session !== session) return;
	const item = close(queue)!;
	if (back) {
		item.waitsSince = now;
		queue.putBack = item.id;
	} else queue.items = queue.items.filter((other) => other !== item);
	return item;
}

/** The user wants this one first, also when it is open in another window. */
export function takeFirst(queue: Queue, id: number, here: Window): Item | undefined {
	if (queue.open?.id !== id && !queue.items.some((item) => item.id === id)) return;
	close(queue);
	return openItem(queue, queue.items.find((item) => item.id === id)!, here);
}

function stillWaits(kind: WaitingKind, ticket: Ticket | undefined, hasProblem: (number: number) => boolean): boolean {
	if (!ticket) return false;
	const { number, status } = ticket;
	if (kind === "stopped") return hasProblem(number);
	// A builder stops to ask, a refiner asks in the text of a refined ticket.
	if (kind === "question") return status === "Stopped" && hasProblem(number);
	if (kind === "refining" || kind === "approve") return status === "Refined";
	if (kind === "test") return status === "Review";
	if (kind === "proposal") return isForLater({ status });
	return true;
}

function isSolved({ kind, tickets, comment }: Item, all: Ticket[], hasProblem: (number: number) => boolean): boolean {
	// A comment needs its answer, whatever happens with its ticket.
	if (!tickets.length || comment) return false;
	return !tickets.some((number) => stillWaits(kind, all.find((ticket) => ticket.number === number), hasProblem));
}

/** `all` are the open tickets as they were at `asked`, what came later is not judged by them. What is open stays until the agent finishes it. */
export function settle(queue: Queue, all: Ticket[], hasProblem: (number: number) => boolean, asked: number): void {
	queue.items = queue.items.filter((item) => item.since >= asked || !isSolved(item, all, hasProblem));
}

/** The text of a ticket has no question any more. */
export function questionAnswered(queue: Queue, number: number): void {
	queue.items = queue.items.filter(({ kind, tickets, comment }) => kind !== "refining" || comment || !tickets.includes(number));
}

/** What waits to be told about the pull request to main is not true any more. */
export function withdrawPullRequest(queue: Queue): void {
	queue.items = queue.items.filter(({ kind }) => kind !== "test");
}

/** What happened to more tickets does not name them, they can still be added while it waits. */
export function withTickets({ text, tickets }: Pick<Item, "text" | "tickets">): string {
	const unnamed = tickets.filter((number) => !new RegExp(`#${number}\\b`).test(text));
	return unnamed.length ? `${text} It is about ${unnamed.map((number) => `#${number}`).join(", ")}.` : text;
}

export function listQueue(queue: Queue): string {
	const line = (item: Item) => `${item.id} ${item.kind}: ${withTickets(item)}`;
	const lines = [...(queue.open ? [`${line(queue.open)} (open)`] : []), ...inOrder(queue.items).map(line)];
	return lines.join("\n") || "Nothing waits.";
}

export const readQueue = (file: string): Queue => ({ ...empty(), ...(fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8"))) });

const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);

/** Only one window changes the queue at a time. */
export function changeQueue<T>(file: string, work: (queue: Queue) => T): T {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const lock = `${file}.lock`;
	while (!take(lock)) pause();
	try {
		const queue = readQueue(file);
		const result = work(queue);
		fs.writeFileSync(`${file}.new`, JSON.stringify(queue));
		fs.renameSync(`${file}.new`, file);
		return result;
	} finally {
		fs.rmSync(lock);
	}
}
