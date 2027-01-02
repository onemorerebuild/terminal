// What the user sees of every ticket: its step, since when, and what it waits for.
import { WAIT } from "./agreement.ts";
import type { Memory, Note, Run, Ticket } from "./memory.ts";

const indented = (text: string) => text.trim().replaceAll("\n", "\n  ");

function doing({ state, why }: Ticket, run: Run | undefined, note: Note | undefined): string {
	if (state === "done") return "done";
	if (state === "user") return `waits for you. ${why}`;
	if (note) return note.text;
	if (run?.outcome === WAIT) return `looks again. ${run.text}`;
	return run && !run.ended ? "runs" : "starts at the next look";
}

export function statusText(memory: Memory): string {
	const tickets = memory.tickets();
	const runs = memory.runs();
	const notes = memory.notes();
	const started = tickets.map((ticket) => {
		const run = runs.find((run) => run.ticket === ticket.number && run.step === ticket.step && run.try === ticket.try);
		const note = notes.find((note) => note.ticket === ticket.number);
		return `#${ticket.number} ${ticket.step}, try ${ticket.try}, since ${ticket.since}: ${indented(doing(ticket, run, note))}`;
	});
	const others = notes
		.filter((note) => !tickets.some(({ number }) => number === note.ticket))
		.map(({ ticket, since, text }) => (ticket === null ? indented(text) : `#${ticket} not started, since ${since}: ${indented(text)}`));
	return [...others, ...started].join("\n") || "There are no tickets.";
}
