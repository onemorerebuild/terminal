export const STATUSES = ["Ideas", "Refine", "Approved", "Building", "Testing", "Done"] as const;
export type Status = (typeof STATUSES)[number];

export const LABELS = ["pty", "vt", "window", "settings", "core", "tools", "docs"] as const;

export type Ticket = { number: number; title: string; status: string; label: string; type: string; author: string; blockers: number[] };

export type News = { kind: "ready" | "merged" | "stopped" | "approved"; text: string };

/** The agent only works on problems, and on what builders cannot build. The rest is a line on the screen of the user, and goes along with their next message. */
export const isForAgent = (news: News) => news.kind === "stopped" || news.kind === "approved";

/** A line that we do not know may be a problem, so it is not thrown away. */
export function readNews(line: string): News {
	try {
		const news = JSON.parse(line);
		if (news.kind && news.text) return news;
	} catch {}
	return { kind: "stopped", text: line };
}

const FOUND_IN_A_SESSION = 3;
const UPDATE_CHARACTERS = 280;
const TITLE_CHARACTERS = 72;
const TICKET_WORDS = 300;
const HOME_FOLDER = /\/(home|Users)\/\w+/;

/** Each check gives the reason to refuse a text, or nothing when it is good. */
export function wrongUpdate(text: string): string | undefined {
	if (!text.trim()) return "The text is empty.";
	if (text.trim().includes("\n")) return "Write one paragraph, without line breaks.";
	if (text.trim().length > UPDATE_CHARACTERS)
		return `The text has ${text.trim().length} characters, at most ${UPDATE_CHARACTERS} are allowed.`;
	return personal(text);
}

export function wrongFound(title: string, text: string, before: number): string | undefined {
	if (before >= FOUND_IN_A_SESSION) return `You already reported ${before}, more is not allowed in a session.`;
	return wrongTitle(title) ?? wrongUpdate(text);
}

export function wrongTitle(title: string): string | undefined {
	if (!title.trim()) return "The title is empty.";
	if (title.includes("\n")) return "The title is one line.";
	if (title.trim().length > TITLE_CHARACTERS)
		return `The title has ${title.trim().length} characters, at most ${TITLE_CHARACTERS} are allowed.`;
	return personal(title);
}

export function wrongBody(body: string): string | undefined {
	const words = body.split(/\s+/).filter(Boolean).length;
	if (!words) return "The ticket is empty.";
	if (words > TICKET_WORDS) return `The ticket has ${words} words, at most ${TICKET_WORDS} are allowed.`;
	return personal(body);
}

export const wrongNew = (title: string, text: string) => wrongTitle(title) ?? wrongBody(text);

export function personal(text: string): string | undefined {
	return HOME_FOLDER.test(text) ? "Leave out the path in a home folder, everything is public." : undefined;
}

/** Only our own tickets, that the user approved. Someone from outside can still change a text after that. */
export function wrongToBuild(ticket: { number: number; status: string; author: string }, us: string): string | undefined {
	if (ticket.status !== "Approved") return `#${ticket.number} is in ${ticket.status}, the user has to approve it first.`;
	if (ticket.author !== us) return `#${ticket.number} is written by ${ticket.author}, make our own ticket of it.`;
}

const isOurs = (ticket: Ticket, us: string) => !wrongToBuild(ticket, us);

/** The user can change the board while other tickets are built. */
export const mayStart = (ticket: { number: number; status: string; author: string; blockers: number[] }, ready: number[], us: string) =>
	!wrongToBuild(ticket, us) && ticket.blockers.every((other) => ready.includes(other));

/** A ticket can have more labels, and builders never get one with `tools`. */
export const labelOf = (labels: string[]) => (labels.includes("tools") ? "tools" : (labels[0] ?? "-"));

/** The tickets come in the order of the board. What another ticket waits for goes first. */
export function toBuild(tickets: Ticket[], us: string): number[] {
	const order: number[] = [];
	const add = (number: number, waiting: number[]): boolean => {
		if (order.includes(number)) return true;
		const ticket = tickets.find((ticket) => ticket.number === number);
		if (!ticket || !isOurs(ticket, us) || ticket.label === "tools" || waiting.includes(number)) return false;
		if (!ticket.blockers.every((other) => add(other, [...waiting, number]))) return false;
		order.push(number);
		return true;
	};
	for (const { number } of tickets) add(number, []);
	return order;
}

/** Builders cannot see the ticket tools. */
export function forMainAgent(tickets: Ticket[], us: string): number[] {
	return tickets.filter((ticket) => isOurs(ticket, us) && ticket.label === "tools" && !ticket.blockers.length).map(({ number }) => number);
}

export function wrongToFinish(ticket: { number: number; status: string; author: string }, us: string): string | undefined {
	if (ticket.status !== "Building") return `#${ticket.number} is in ${ticket.status}, start it first.`;
	if (ticket.author !== us) return `#${ticket.number} is written by ${ticket.author}, make our own ticket of it.`;
}

export function wrongOrder(number: number, waitsFor: number[], tickets: Pick<Ticket, "number" | "blockers">[]): string | undefined {
	const seen = new Set(waitsFor);
	for (const other of seen) for (const next of tickets.find((ticket) => ticket.number === other)?.blockers ?? []) seen.add(next);
	return seen.has(number) ? `#${number} would wait for itself.` : undefined;
}

export function orderChanges(now: number[], waitsFor: number[]): { added: number[]; removed: number[] } {
	return {
		added: [...new Set(waitsFor)].filter((other) => !now.includes(other)),
		removed: now.filter((other) => !waitsFor.includes(other)),
	};
}

export function folderName(number: number, title: string): string {
	const words = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	return `${number}-${words.slice(0, 40).replace(/-$/, "")}`;
}

export function line(ticket: Ticket, us: string): string {
	const outsider = ticket.author === us ? "" : ` (by ${ticket.author})`;
	const order = ticket.blockers.length ? ` (waits for ${ticket.blockers.map((other) => `#${other}`).join(", ")})` : "";
	return `#${ticket.number} ${ticket.status} ${ticket.type} ${ticket.label} ${ticket.title}${order}${outsider}`;
}
