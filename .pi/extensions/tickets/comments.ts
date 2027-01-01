// What the user writes under a ticket: which comments are new, who answers them, and what still has no answer.
import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { take } from "./github.ts";
import { type Comment, commentsText, isBeingBuilt, type News, quoted, isFromUser, type Status, wrongToRewrite } from "./rules.ts";

export type Written = Comment & { id: number; number: number; hasEyes: boolean };

const COMMENT_KINDS = ["answer", "change", "question", "unsure"] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];

/** `seen`: it has its 👀. Without a kind it still has to be sorted. */
export type Taken = Pick<Written, "id" | "number" | "body" | "createdAt"> & { seen?: boolean; kind?: CommentKind };

/** `since` is when the newest comment of the last look was written. */
type Comments = { since?: string; taken: Taken[] };

export const isNewComment = (comment: Written, us: string) => isFromUser(comment, us) && !comment.hasEyes;

export const readComments = (file: string): Comments => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { taken: [] });

function save(file: string, comments: Comments): void {
	fs.writeFileSync(`${file}.new`, JSON.stringify(comments));
	fs.renameSync(`${file}.new`, file);
}

/** Only one process changes the comments at a time. */
async function alone(file: string, work: (comments: Comments) => Promise<void> | void): Promise<void> {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const lock = `${file}.lock`;
	while (!take(lock)) await wait(20);
	try {
		const comments = readComments(file);
		await work(comments);
		save(file, comments);
	} finally {
		fs.rmSync(lock);
	}
}

type GitHub = {
	writtenSince(since: string): Promise<Written[]>;
	openNumbers(): Promise<number[]>;
	/** Gives a comment its 👀, or false when it is gone. */
	see(id: number): Promise<boolean>;
};

/** The first look ever only remembers when it was. */
export const takeComments = (file: string, us: string, now: string, { writtenSince, openNumbers, see }: GitHub) =>
	alone(file, async (comments) => {
		const { since } = comments;
		if (!since) return void (comments.since = now);
		// GitHub also gives older ones that were changed.
		const written = (await writtenSince(since)).filter(({ createdAt }) => createdAt >= since);
		const found = written.filter((comment) => isNewComment(comment, us) && !comments.taken.some(({ id }) => id === comment.id));
		const open = found.length ? await openNumbers() : [];
		for (const { id, number, body, createdAt } of found) if (open.includes(number)) comments.taken.push({ id, number, body, createdAt });
		comments.since = written.map(({ createdAt }) => createdAt).reduce((newest, one) => (one > newest ? one : newest), since);
		// Saved before the 👀, else one that has it can be lost.
		save(file, comments);
		for (const comment of comments.taken.filter(({ seen }) => !seen)) {
			if (await see(comment.id)) comment.seen = true;
			else comments.taken = comments.taken.filter((other) => other !== comment);
			save(file, comments);
		}
	});

export const toSort = ({ taken }: Comments) => taken.filter(({ seen, kind }) => seen && !kind);
export const toRefineFor = ({ taken }: Comments) => taken.filter(({ kind }) => kind);

const setKind = (file: string, id: number, kind: CommentKind) =>
	alone(file, ({ taken }) => {
		taken.find((comment) => comment.id === id)!.kind = kind;
	});

const finished = (file: string, id: number) =>
	alone(file, (comments) => {
		comments.taken = comments.taken.filter((comment) => comment.id !== id);
	});

/** The text of a ticket that is being built stays, so what is written there is always for the host. */
export const whoAnswers = (kind: CommentKind, status: string): "refiner" | "host" =>
	!isBeingBuilt(status) && (kind === "answer" || kind === "change") ? "refiner" : "host";

type Talk = {
	statusOf(number: number): Promise<string>;
	sort(comment: Taken): Promise<CommentKind>;
	/** Gives whether the refiner put its answer under the ticket. */
	refine(comment: Taken): Promise<boolean>;
	toHost(news: News): void;
};

/** What is for the host goes to the queue, what is for the refiner waits for its turn. */
export async function sortComments(file: string, { statusOf, sort, toHost }: Omit<Talk, "refine">): Promise<void> {
	for (let comment; (comment = toSort(readComments(file))[0]); ) {
		const status = await statusOf(comment.number);
		const kind = isBeingBuilt(status) ? "unsure" : await sort(comment);
		if (whoAnswers(kind, status) === "refiner") await setKind(file, comment.id, kind);
		else {
			toHost(newsForHost(comment, status));
			await finished(file, comment.id);
		}
	}
}

/** All comments under one ticket. */
export async function refineComments(file: string, number: number, { statusOf, refine, toHost }: Omit<Talk, "sort">): Promise<void> {
	for (let comment; (comment = toRefineFor(readComments(file)).find((one) => one.number === number)); ) {
		// It can have been approved and started while the comment waited.
		const isForRefiner = whoAnswers(comment.kind!, await statusOf(comment.number)) === "refiner";
		const isAnswered = isForRefiner && (await refine(comment));
		if (!isAnswered) toHost(newsForHost(comment, await statusOf(comment.number), isForRefiner));
		await finished(file, comment.id);
	}
}

/** In the queue it has the place of a question about a ticket that is approved or being built, or of one while refining. */
export function newsForHost({ number, body, createdAt }: Taken, status: string, refinerStopped = false): News {
	const what = isBeingBuilt(status)
		? `It is in ${status}, so its text stays. Talk about it with the user. What has to change becomes a new ticket that names #${number}.`
		: "Read it with ticket_read. When something has to be found out, send a researcher first. When its text has to change, use ticket_text.";
	const stopped = refinerStopped ? "The refiner had it, and stopped without an answer. Look first what it changed.\n" : "";
	const text = `The user wrote under #${number}:\n${quoted(body)}\n${stopped}${what} Put your answer under the ticket with ticket_answer.`;
	return { kind: status === "Approved" || isBeingBuilt(status) ? "question" : "refining", text, tickets: [number], comment: createdAt };
}

export const refinerTask = ({ number, body }: Taken) =>
	`The user wrote under #${number}:\n${quoted(body)}\nChange the text of #${number} with ticket_text, only what the user asks. Then put under it with ticket_answer what changed. This is not a round: leave the other tickets as they are.`;

export const sortPrompt = (ticket: { title: string; body: string; comments: Comment[] }, { body }: Taken, us: string) => `The user wrote a comment under a ticket. Say what kind it is with one word, and nothing else:

answer - it answers a question that is in the text of the ticket
change - it asks to change the text of the ticket, or agrees with a change that was proposed under it
question - it asks us something
unsure - it is something else, it is more than one of these, or you are not sure

The ticket:

# ${ticket.title}

${ticket.body}${commentsText(ticket.comments, us)}

The comment to sort:

${quoted(body)}`;

export function kindIn(said: string): CommentKind {
	const word = said.trim().toLowerCase().replace(/[^a-z]+$/, "");
	return COMMENT_KINDS.find((kind) => kind === word) ?? "unsure";
}

/** Changes only the text. What is approved leaves Approved first, so that nobody starts to build a text that the user did not read. */
export async function rewrite(number: number, status: string, text: string, { move, write }: { move(number: number, status: Status): Promise<void>; write(number: number, text: string): Promise<void> }): Promise<string> {
	const wrong = wrongToRewrite(number, status);
	if (wrong) throw new Error(wrong);
	if (status === "Approved") await move(number, "Refined");
	await write(number, text);
	return status === "Approved" ? "Refined" : status;
}
