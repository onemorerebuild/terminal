// The progress log. Lines are only added, so the number of a line stays its name.
import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { addComment, command, progressLog, progressOf, saveProgress, sessions } from "./github.ts";
import { BEING_BUILT, type Finding } from "./rules.ts";
import type { TimedStep } from "./standstill.ts";
import { wentOn } from "./steps.ts";

export const LINE_KINDS = ["decided", "chosen", "found", "question"] as const;
const APPROVED = ["Approved", ...BEING_BUILT, "Done"];

export type Message = { id: string; role: string; text: string };
export type Draft = { ticket: number; kind: string; words: string; quote: string; approved_in?: number; closes?: number };
export type Source = {
	profile: string;
	session: string;
	messages: Message[];
	/** Nobody types in a session without a screen, its prompts are from a script. */
	hasUser: boolean;
	/** The status on the board of the ticket in `approved_in`. */
	approvedStatus?: string;
};
export type Line = {
	at: string;
	profile: string;
	ticket: number;
	kind: (typeof LINE_KINDS)[number];
	words: string;
	/** What a script did by itself has none. */
	message?: { session: string; id: string };
	sentence?: string;
	approvedIn?: number;
	closes?: number;
	/** How the builder came to the mistake that a reviewer found, or "new". */
	pitfall?: string;
	/** Where the mistake was made. */
	where?: string;
	/** The skill that a mistake counts for, when no reviewer found it. */
	skill?: string;
	/** Of the line of a proposal: the lines of the mistakes that it is about. */
	proposes?: number[];
};
export type NumberedLine = Line & { number: number; closedBy?: number };

export function readLog(file: string): NumberedLine[] {
	if (!fs.existsSync(file)) return [];
	const lines: Line[] = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
	const closers = new Map(lines.map((line, index) => [line.closes, index + 1]));
	return lines.map((line, index) => ({ ...line, number: index + 1, closedBy: closers.get(index + 1) }));
}

export function addLine(file: string, { ticket, kind, words, quote, approved_in, closes }: Draft, source: Source): void {
	if (!LINE_KINDS.some((known) => known === kind)) throw new Error(`There is no kind "${kind}". The kinds are: ${LINE_KINDS.join(", ")}.`);
	const found = quote.trim() ? source.messages.filter((message) => message.text.includes(quote)) : [];
	if (!found.length) throw new Error("There is no such message: no message of this session has the words of quote.");
	let message = found.at(-1)!;
	let sentence: string | undefined;
	if (kind === "decided" && approved_in === undefined) {
		const said = source.hasUser ? found.findLast((other) => other.role === "user") : undefined;
		if (!said) throw new Error("decided needs a sentence of the user as quote, or an approved ticket in approved_in.");
		message = said;
		sentence = quote;
	}
	if (approved_in !== undefined && !APPROVED.includes(source.approvedStatus ?? ""))
		throw new Error(`#${approved_in} is not a ticket that the user approved.`);
	if (closes !== undefined && !openQuestions(readLog(file)).some((line) => line.number === closes))
		throw new Error(`Line ${closes} is not an open question.`);
	const line: Line = {
		at: new Date().toISOString(),
		profile: source.profile,
		ticket,
		kind: kind as Line["kind"],
		words,
		message: { session: source.session, id: message.id },
		sentence,
		approvedIn: approved_in,
		closes,
	};
	append(file, line);
}

/** What a script did without asking anyone. */
export const addScriptLine = (file: string, ticket: number, words: string) =>
	append(file, { at: new Date().toISOString(), profile: "script", ticket, kind: "found", words });

/** Told under the ticket and in the log, the user gets no message. */
export async function wentOnByItself(number: number, words: string): Promise<void> {
	await addComment(number, wentOn(words, sessions(progressOf(number))));
	addScriptLine(progressLog, number, words);
}

/** The next time that this step of the ticket stands still, it is told. */
export async function triedAgain(number: number, step: TimedStep, words: string): Promise<void> {
	saveProgress(number, { triedAgain: [...new Set([...(progressOf(number).triedAgain ?? []), step])] });
	await wentOnByItself(number, words);
}

type Mistake = Pick<Finding, "wrong" | "pitfall"> & Pick<Line, "where" | "skill">;

/** Each with the pitfall that it was given. */
export function addFindings(file: string, ticket: number, profile: string, message: Line["message"], found: Mistake[]): void {
	const at = new Date().toISOString();
	for (const { wrong, pitfall, where, skill } of found) append(file, { at, profile, ticket, kind: "found", words: wrong, message, pitfall, where, skill });
}

/** `ticket` is the proposal, `mistakes` are the lines that it is about. */
export const addProposal = (file: string, ticket: number, profile: string, words: string, pitfall: string, mistakes: number[]) =>
	append(file, { at: new Date().toISOString(), profile, ticket, kind: "chosen", words, pitfall, proposes: mistakes });

function append(file: string, line: Line): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	// One write at the end of the file, so processes that write at the same time do not mix.
	fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
}

export const openQuestions = (lines: NumberedLine[]) => lines.filter((line) => line.kind === "question" && line.closedBy === undefined);

/** The questions that are closed, and the lines that closed them. */
export const closedQuestions = (lines: NumberedLine[]) => lines.filter((line) => line.closedBy !== undefined || line.closes !== undefined);

export const decisions = (lines: NumberedLine[]) => lines.filter((line) => line.kind === "decided");

export const linesOf = (lines: NumberedLine[], ticket: number) => lines.filter((line) => line.ticket === ticket);

export function showLines(lines: NumberedLine[]): string {
	const show = ({ number, at, profile, ticket, kind, words, message, sentence, approvedIn, closes, closedBy, pitfall }: NumberedLine) =>
		[
			`${number}. ${at} ${profile} #${ticket} ${kind}: ${words}`,
			sentence && `(the user said: "${sentence}")`,
			pitfall && `(pitfall: ${pitfall})`,
			approvedIn !== undefined && `(approved in #${approvedIn})`,
			closes !== undefined && `(closes ${closes})`,
			closedBy !== undefined && `(closed by ${closedBy})`,
			message && `[message ${message.id} of ${message.session}]`,
		]
			.filter(Boolean)
			.join(" ");
	return lines.map(show).join("\n") || "No lines.";
}

function startText(lines: NumberedLine[], kinds: Line["kind"][], ticket?: number): string | undefined {
	const open = (ticket === undefined ? lines : linesOf(lines, ticket)).filter((line) => kinds.includes(line.kind) && line.closedBy === undefined);
	if (!open.length) return;
	const head = "Open for you in the progress log. The text of a ticket goes before a line here, ask for the rest with ticket_log_read.";
	// Without who said what: an agent does not get the conversation with the user.
	return [head, ...open.map(({ number, ticket, kind, words }) => `${number}. #${ticket} ${kind}: ${words}`)].join("\n");
}

/** The kind of message in a session that has lines of the log. */
export const FROM_LOG = "log";

/** With the first turn of a session. `kinds` are those of its profile. */
export function giveAtStart(pi: ExtensionAPI, file: string, kinds: () => Line["kind"][], ticket?: number): void {
	pi.on("before_agent_start", async (_event, ctx) => {
		if (ctx.sessionManager.getEntries().some((entry) => entry.type === "message")) return;
		const content = startText(readLog(file), kinds(), ticket);
		if (content) return { message: { customType: FROM_LOG, content, display: false } };
	});
}

/** What git knows about a ticket now: its branches, and where its last commit is. */
export async function gitStatus(repo: string, ticket: number): Promise<string> {
	const git = (...args: string[]) => command("git", args, repo);
	const names = async (...args: string[]) => (await git("branch", "--format=%(refname:short)", ...args)).split("\n").filter(Boolean).join(", ");
	const branches = await names("--list", `ticket/${ticket}-*`);
	const last = await git("log", "--all", "-1", `--grep=^Ticket ${ticket}:`, "--format=%H");
	const inIt = last && (await names("-a", "--contains", last, "--list", "main", "origin/main", "origin/dev"));
	const where = last ? `Its last commit ${last.slice(0, 7)} is in ${inIt || "no main and no dev"}.` : "No commit of it.";
	return `${branches ? `Branches: ${branches}.` : "No branch of its own."} ${where}`;
}
