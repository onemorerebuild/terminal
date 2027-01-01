// Makes lines for the progress log from the new part of a session.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Asked } from "./approve.ts";
import { take } from "./github.ts";
import { addLine, type Draft, FROM_LOG, type Message, openQuestions, readLog, showLines, type Source } from "./progress.ts";

type Part = { type: string; text?: string; id?: string; name?: string; arguments?: Record<string, unknown> };
type Content = string | Part[];
/** An entry of a session of pi, with only what is used here. */
export type Entry = { type: string; id: string; customType?: string; details?: Asked; content?: Content; message?: { role: string; content?: Content } };

const textOf = (content: Content) => (typeof content === "string" ? content : content.flatMap((part) => (part.type === "text" ? part.text : [])).join("\n"));

export const messagesOf = (entries: Entry[]): Message[] =>
	entries.flatMap(({ type, id, message }) => (type === "message" && message?.content !== undefined ? { id, role: message.role, text: textOf(message.content) } : []));

/** The message in which an agent called a tool. */
export const messageWithCall = (entries: Entry[], call: string): string | undefined =>
	entries.find(({ message }) => Array.isArray(message?.content) && message.content.some(({ type, id }) => type === "toolCall" && id === call))?.id;

/** What an extension put in the conversation, such as the handover of a researcher. What came from the log is in it already. */
const addedByScripts = (entries: Entry[]): Message[] =>
	entries.flatMap(({ type, id, customType, content }) => (type === "custom_message" && customType !== FROM_LOG ? { id, role: "script", text: textOf(content!) } : []));

const LONG = 500;
/** The result of a command is mostly at its end. */
const withoutMiddle = (text: string) => (text.length > LONG ? `${text.slice(0, 200)} … ${text.slice(-300)}` : text);

function callsIn({ message }: Entry): string[] {
	if (message?.role !== "assistant" || !Array.isArray(message.content)) return [];
	return message.content.flatMap(({ type, name, arguments: given = {} }) => {
		if (type !== "toolCall") return [];
		const values = Object.entries(given).map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
		return `[agent runs ${name}] ${withoutMiddle(values.join("\n"))}`;
	});
}

/** What the model gets of a part: who said what, without the thinking and the long output. */
export function partText(entries: Entry[], hasUser: boolean): string {
	const names: Record<string, string> = { user: hasUser ? "user" : "script", assistant: "agent", toolResult: "tool", script: "script" };
	return entries
		.flatMap((entry) => {
			const said = [...messagesOf([entry]), ...addedByScripts([entry])]
				.filter(({ role, text }) => names[role] && text.trim())
				.map(({ role, text }) => `[${names[role]}] ${role === "toolResult" ? withoutMiddle(text) : text}`);
			return [...said, ...callsIn(entry)];
		})
		.join("\n\n");
}

export const INSTRUCTION = `You keep the progress log of a project. You get a new part of a session, and write down what has to be known later: what was decided, chosen or found, and what is still open.

Your answer has one JSON object on each line, and nothing else:
{"ticket": 12, "kind": "found", "words": "Starting takes 4 ms", "quote": "I measured 4 ms"}

ticket is the number of the ticket that the line is about. Leave out what is not about a ticket.

kind is one of these:
- decided: the user chose or approved it. quote is the sentence in which the user says so, from a message of [user]. When only the agent said, proposed or planned it, it is not decided.
- chosen: the agent picked by itself how something works or is done, while another choice was possible.
- found: something that was found out or measured, such as a cause or a number.
- question: something that nobody has answered when this part ends. What is answered or done further on in this part is not a question.

words says it in at most 15 words, in English, for someone who does not know the session.

quote is copied exactly from one message of [user], [agent], [tool] or [script], in its own language. Do not quote what is after [agent runs ...], and do not quote over a "…", where text was left out.

closes is only there when the line answers a question of the list of open questions. It is the number at the start of that question.

What an agent tells at the end of its work often has several lines: what it picked, what it measured, and what does not work.

Leave out how far a ticket is: that it is approved, started, built, tested, committed, reviewed or merged, or which pull request it has. Leave out what is in the log already. When nothing is left, answer: none`;

type Refused = { line: string; reason: string };

function inputFor(text: string, session: string, ticket: number | undefined, progress: string): string {
	const log = readLog(progress);
	return [
		ticket ? `This session is about ticket #${ticket}.` : "This session has no ticket of its own.",
		`# Open questions\n\n${showLines(openQuestions(log))}`,
		`# In the log already from this session\n\n${showLines(log.filter(({ message }) => message?.session === session))}`,
		`# The new part of the session\n\n${text}`,
	].join("\n\n");
}

const onceMore = (refused: Refused[]) =>
	`# Refused\n\nYou answered this already. These lines were refused, the others are in the log. Give only these again, with what was wrong solved, or leave them out.\n\n${refused.map(({ line, reason }) => `${line}\nRefused: ${reason}`).join("\n\n")}`;

const linesIn = (answer: string) =>
	answer
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line && line !== "none" && !line.startsWith("```"));

function readDraft(line: string): Draft {
	let given: Record<string, unknown>;
	try {
		given = Object(JSON.parse(line));
	} catch {
		throw new Error("This is not a JSON object on one line.");
	}
	const { ticket, kind, words, quote, closes } = given;
	if (!Number.isInteger(ticket)) throw new Error("ticket is not a number.");
	for (const [name, value] of Object.entries({ kind, words, quote })) if (typeof value !== "string" || !value.trim()) throw new Error(`${name} has no text.`);
	if (closes !== undefined && !Number.isInteger(closes)) throw new Error("closes is not a number.");
	return { ticket, kind, words, quote, closes } as Draft;
}

export type Followed = {
	file: string;
	/** Has the last entry of the session that is done. */
	position: string;
	profile: string;
	ticket?: number;
	hasUser: boolean;
};

/** What was there before the session is followed is not new, such as what a fork takes along. */
export function startAfter(position: string, entry: string): void {
	if (fs.existsSync(position)) return;
	fs.mkdirSync(path.dirname(position), { recursive: true });
	fs.writeFileSync(position, entry);
}

/** pi can be writing the last line. */
const entriesOf = (file: string): Entry[] =>
	fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").slice(0, -1).map((line) => JSON.parse(line)) : [];

type Log = { progress: string; ask: (input: string) => Promise<string>; note: (text: string) => void };

async function logPart({ file, position, profile, ticket, hasUser }: Followed, { progress, ask, note }: Log): Promise<void> {
	const entries = entriesOf(file);
	const done = fs.readFileSync(position, "utf8");
	const part = entries.slice(entries.findIndex(({ id }) => id === done) + 1);
	if (!part.length) return;
	const isDone = () => fs.writeFileSync(position, part.at(-1)!.id);
	const text = partText(part, hasUser);
	if (!text) return isDone();

	const session = entries[0].id;
	const source: Source = { profile, session, messages: [...messagesOf(part), ...addedByScripts(part)], hasUser };
	const add = (answer: string) =>
		linesIn(answer).flatMap((line): Refused[] => {
			try {
				addLine(progress, readDraft(line), source);
				return [];
			} catch (error) {
				return [{ line, reason: (error as Error).message }];
			}
		});
	const input = inputFor(text, session, ticket, progress);
	const refused = add(await ask(input));
	// Before the second time, so that what is in the log can not get in it again.
	isDone();
	if (!refused.length) return;
	for (const { line, reason } of refused) note(`Refused: ${line} ${reason}`);
	for (const { line, reason } of add(await ask(`${input}\n\n${onceMore(refused)}`))) note(`Left out: ${line} ${reason}`);
}

const LOOK_AGAIN = 200;

/** Logs what is new in a session. The end of a session and the start of the next can both want the same part. */
export async function logNewPart(followed: Followed, log: Log): Promise<void> {
	const lock = `${followed.position}.lock`;
	while (!take(lock)) await new Promise((done) => setTimeout(done, LOOK_AGAIN));
	try {
		await logPart(followed, log);
	} finally {
		fs.rmSync(lock);
	}
}
