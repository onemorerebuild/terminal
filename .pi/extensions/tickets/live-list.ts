// The one live list of what happens now, which the host gets with every message. Made without a model.
import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isAtWork, isForUser, boardLine, type CardTicket, type LineFacts } from "./board-line.ts";
import { boardLink, isAlive, isTaken, linkOf, lock, logs, mainPullRequests, type MainPullRequest, openTickets, progressOf, project, pullRequestFile, queueFile, root, saidLog, waitingTickets } from "./github.ts";
import { BRANCH, readPullRequest } from "./pull-request.ts";
import { readQueue } from "./queue.ts";
import { countWords } from "./rules.ts";
import { lasting, type Said, type Seen, standstills } from "./standstill.ts";
import { briefAfterMinutes, longestMinutes } from "./templates.ts";

const MOST_WORDS = 400;
/** Room for the line that says how old the list is. */
const HEAD_WORDS = 50;
const JUST_MERGED = 3;
/** An older list is looked up again. */
const FRESH = 5_000;
/** The message of the user does not wait longer for GitHub. */
const LONGEST_WAIT = 5_000;

const liveFile = path.join(logs, "live.json");
export const seenFile = path.join(logs, "standstills.json");

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const writtenAt = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

export const readSeen = (): Seen => JSON.parse(read(seenFile) || "{}");

/** What the lines of the board, the standstills and the live list are all made from. */
export async function gatherFacts(): Promise<LineFacts> {
	const [waiting, tickets] = await Promise.all([waitingTickets(), openTickets()]);
	const said: Said[] = read(saidLog).split("\n").filter(Boolean).map((line) => JSON.parse(line));
	return {
		tickets,
		waiting,
		us: project.agent,
		progressOf,
		writtenAt: (number) => writtenAt(path.join(logs, `${number}.json`)) ?? 0,
		isAlive,
		chainRuns: isTaken(lock),
		queue: readQueue(queueFile),
		pullRequest: readPullRequest(pullRequestFile),
		said,
		longestMinutes: longestMinutes(root),
		briefAfterMinutes: briefAfterMinutes(root),
		now: Date.now(),
	};
}

type Entry = { number: number; full: string };
type Section = { name: string; entries: Entry[] };

/** Only the first `full` tickets have their whole line, the others only their number. */
function sectionText({ name, entries }: Section, full: number): string {
	if (!entries.length) return `${name}: nothing`;
	const others = entries.slice(full).map(({ number }) => `#${number}`);
	return [`${name}:`, ...entries.slice(0, full).map((entry) => entry.full), ...(others.length ? [`- also ${others.join(", ")}`] : [])].join("\n");
}

function withinLimit(sections: Section[], after: string): string {
	for (let full = sections.reduce((sum, { entries }) => sum + entries.length, 0); ; full--) {
		let left = full;
		const texts = sections.map((section) => {
			const text = sectionText(section, left);
			left = Math.max(0, left - section.entries.length);
			return text;
		});
		const text = [...texts, after].join("\n");
		if (!full || countWords(text) <= MOST_WORDS - HEAD_WORDS) return text;
	}
}

const clock = (time: string) => new Date(time).toTimeString().slice(0, 5);

function pullRequestLines(pullRequests: MainPullRequest[]): string {
	const open = pullRequests.filter(({ state }) => state === "OPEN").map(({ title, url }) => `- open: ${title} ${url}`);
	const merged = pullRequests
		.filter(({ state }) => state === "MERGED")
		.sort((a, b) => Date.parse(b.mergedAt!) - Date.parse(a.mergedAt!))
		.slice(0, JUST_MERGED)
		.map(({ title, url, mergedAt }) => `- merged at ${clock(mergedAt!)}: ${title} ${url}`);
	const lines = [...open, ...merged];
	return lines.length ? ["Pull requests to main:", ...lines].join("\n") : "Pull requests to main: none";
}

/** `pullRequests` are the ones to main, the newest first. */
export function liveList(facts: LineFacts, seen: Seen, pullRequests: MainPullRequest[]): string {
	const toMain = pullRequests.find(({ headRefName }) => headRefName === BRANCH);
	// Merged, before a script moved its tickets.
	const tickets = facts.tickets.map((ticket) => (toMain?.state === "MERGED" && ticket.status === "Review" ? { ...ticket, status: "Done" } : ticket));
	const now = { ...facts, tickets };
	const still = new Set(lasting(seen, standstills(now), now.now).flatMap((one) => one.tickets));
	const linkFor = ({ number, status }: CardTicket) => (status !== "Review" ? linkOf(number) : toMain?.state === "OPEN" ? toMain.url : boardLink);
	const all = tickets.map((ticket) => ({ ticket, line: boardLine(now, ticket) }));
	const section = (name: string, isIn: (one: (typeof all)[number]) => boolean, link?: (ticket: CardTicket) => string): Section => ({
		name,
		entries: all.filter(isIn).map(({ ticket, line }) => ({ number: ticket.number, full: [`- #${ticket.number} ${ticket.title}: ${line}`, link?.(ticket)].filter(Boolean).join(" ") })),
	});
	const sections = [
		section("Runs", ({ ticket, line }) => !still.has(ticket.number) && isAtWork(line)),
		section("Stands still", ({ ticket }) => still.has(ticket.number)),
		section("Waits for the user", ({ ticket, line }) => !still.has(ticket.number) && isForUser(line), linkFor),
	];
	return withinLimit(sections, pullRequestLines(pullRequests));
}

type Kept = { at: number; text: string };

export function keepList(file: string, kept: Kept): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	// Others read it at any moment.
	const next = `${file}.${process.pid}`;
	fs.writeFileSync(next, JSON.stringify(kept));
	fs.renameSync(next, file);
}

export async function writeLiveList(facts: LineFacts, seen: Seen): Promise<void> {
	keepList(liveFile, { at: facts.now, text: liveList(facts, seen, await mainPullRequests()) });
}

const lookUpList = async () => writeLiveList(await gatherFacts(), readSeen());

const ago = (milliseconds: number) => (milliseconds < 60_000 ? `${Math.round(milliseconds / 1000)} seconds` : `${Math.floor(milliseconds / 60_000)} minutes`);

const keptIn = (file: string): Kept | undefined => JSON.parse(read(file) || "null") ?? undefined;

async function within(milliseconds: number, work: Promise<void>): Promise<void> {
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<never>((_done, failed) => (timer = setTimeout(() => failed(new Error(`no answer in ${ago(milliseconds)}`)), milliseconds)));
	try {
		await Promise.race([work, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The list as it is now. `lookUp` writes a new one in `file`. */
export async function currentList(file: string, lookUp: () => Promise<void>, longestWait = LONGEST_WAIT): Promise<string> {
	let kept = keptIn(file);
	let problem: string | undefined;
	if (!kept || Date.now() - kept.at > FRESH) {
		try {
			await within(longestWait, lookUp());
		} catch (error) {
			problem = (error as Error).message;
		}
		kept = keptIn(file);
	}
	if (!kept) return `There is no live status yet, it could not be looked up: ${problem}`;
	const head = [
		`Live status, ${ago(Date.now() - kept.at)} old. A script made it, the user does not see it. It replaces every status from before in this conversation.`,
		problem && `It could not be looked up again: ${problem}`,
	];
	return [...head.filter(Boolean), kept.text].join("\n");
}

/** Each request to the model has one list, right after the newest message of the user or of what woke the host. It is not kept in the session. */
export function giveLiveList(pi: ExtensionAPI): void {
	let given: { after: number; text: string } | undefined;
	pi.on("context", async ({ messages }) => {
		const newest = messages.findLastIndex(({ role }) => role === "user" || role === "custom");
		if (newest < 0) return;
		const { timestamp } = messages[newest];
		// The same one while the host works on that message.
		if (given?.after !== timestamp) given = { after: timestamp, text: await currentList(liveFile, lookUpList) };
		const list = { role: "custom" as const, customType: "live", content: given.text, display: false, timestamp };
		return { messages: messages.toSpliced(newest + 1, 0, list) };
	});
}
