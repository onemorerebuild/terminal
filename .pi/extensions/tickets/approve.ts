// A yes of the user in the chat approves what a brief asked about.
import { type Entry, messagesOf } from "./session-log.ts";
import type { Status } from "./rules.ts";
import { approvedInChat, type Step, wrongComment } from "./steps.ts";

/** What a brief keeps in the session, so that a yes can be laid next to it. */
export type Asked = { toApprove: number[] };
export type Approving = {
	move(number: number, to: Status): Promise<void>;
	comment(number: number, step: Step): Promise<void>;
};

/** The last message of the user, when it came after a brief that asked to approve this ticket. */
function answerTo(entries: Entry[], number: number): string | undefined {
	const brief = entries.findIndex(({ customType, details }) => customType === "tickets" && details?.toApprove.includes(number));
	if (brief < 0) return;
	return messagesOf(entries.slice(brief)).findLast(({ role }) => role === "user")?.text;
}

function wrongYes({ number, status }: { number: number; status: string }, sentence: string, entries: Entry[]): string | undefined {
	const answer = answerTo(entries, number);
	if (answer === undefined) return `No brief in this chat asked to approve #${number} with an answer of the user after it. Ask which ticket the user means.`;
	if (!sentence.trim() || !answer.includes(sentence.trim())) return "The sentence is not in the last message of the user, copy it exactly.";
	if (status !== "Refined") return `#${number} is in ${status}, only a ticket in Refined can be approved.`;
}

export async function approveByYes(ticket: { number: number; status: string }, sentence: string, entries: Entry[], sessions: string, board: Approving): Promise<void> {
	const step = approvedInChat(sentence, sessions);
	const wrong = wrongYes(ticket, sentence, entries) ?? wrongComment(step);
	if (wrong) throw new Error(wrong);
	await board.move(ticket.number, "Approved");
	await board.comment(ticket.number, step);
}
