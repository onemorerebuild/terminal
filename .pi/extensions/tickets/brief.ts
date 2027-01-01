// What waits for the user as a short brief in Dutch: one subject, what to do, and the link. No model is asked.
import type { Asked } from "./approve.ts";
import { boardLink, linkOf } from "./github.ts";
import { type Item, withTickets } from "./queue.ts";
import type { OpenPullRequest } from "./pull-request.ts";
import { countWords, cutTo, hasQuestion, type News, questionIn, type Ticket } from "./rules.ts";

export type Brief = { text: string; items: Item[]; /** What did not have to fit in the brief. */ forHost?: string; asked?: Asked };
/** The link does not count for the limit. */
type Content = { /** What it is about, the longest first. */ ways: string[]; toDo: string; link: string };
export type Facts = { tickets: { number: number; title: string; body: string; status: string }[]; questionOf: (number: number) => string | undefined; words: number };

const ANSWER = "Antwoord gewoon hier in de chat.";

/** All names, and then always one less. */
const listed = (names: string[]) => names.map((_name, left) => `${names.slice(0, names.length - left).join(", ")}${left ? ` en nog ${left}` : ""}.`);

const joined = (items: Item[]) => [...new Set(items.flatMap(({ tickets }) => tickets))];

function contentOf(items: Item[], { tickets, questionOf }: Facts): Content | undefined {
	const [{ kind, link }] = items;
	const numbers = joined(items);
	const ticketOf = (number: number) => tickets.find((ticket) => ticket.number === number)!;
	const nameOf = (number: number) => `"${ticketOf(number).title}"`;
	const [first] = numbers;
	const linkOfAll = numbers.length === 1 ? linkOf(first) : boardLink;
	if (kind === "test") return { ways: listed(numbers.map(nameOf)).map((names) => `Pull request klaar om te mergen: ${names}`), toDo: "Wat je kunt proberen staat achter de link.", link: link! };
	if (kind === "approve") {
		const what = numbers.length === 1 ? "Ticket" : `${numbers.length} tickets`;
		return { ways: listed(numbers.map(nameOf)).map((names) => `${what} klaar om te lezen in Refined: ${names}`), toDo: "Zet op Approved wat goed is.", link: linkOfAll };
	}
	if (kind === "proposal") {
		const proposed = items.map(({ tickets: [number], proposes }) => ({ what: `${nameOf(number)} ${proposes!.to === "Next" ? "naar Next" : "weg"}`, reason: proposes!.reason }));
		const withReasons = proposed.map(({ what, reason }) => `\n${what}: ${reason}`).join("");
		const without = listed(proposed.map(({ what }) => what)).map((names) => ` ${names}`);
		return { ways: [withReasons, ...without].map((proposals) => `De keeper stelt voor:${proposals}`), toDo: "Verplaats of sluit op het bord wat je wilt.", link: linkOfAll };
	}
	if (kind === "stopped") {
		const what = ticketOf(first).status === "Review" ? "De pull request kan niet gemerged worden" : "Werk is gestopt";
		return { ways: listed(numbers.map(nameOf)).map((names) => `${what}: ${names}`), toDo: "Zeg in de chat hoe het verder gaat.", link: link! };
	}
	const question = kind === "question" ? questionOf(first) : questionIn(ticketOf(first).body);
	const asks = (name: string) => (kind === "question" ? `De bouwer van ${name} vraagt:` : `Vraag bij ${name}:`);
	// The question matters more than the title.
	if (question) return { ways: [nameOf(first), `#${first}`].map((name) => `${asks(name)} ${question}`), toDo: ANSWER, link: linkOf(first) };
}

type Overdue = Pick<Ticket, "number" | "status"> & { body: string };
type OverdueFacts = { questionOf: Facts["questionOf"]; pullRequest?: Pick<OpenPullRequest, "state">; pullRequestLink: string };

/** What makes a brief for tickets that waited too long without one. */
export function overdueNews(overdue: Overdue[], { questionOf, pullRequest, pullRequestLink }: OverdueFacts): News[] {
	const news = (kind: News["kind"], tickets: number[], link: string): News => ({ kind, tickets, link, text: `Waits for you: ${tickets.map((number) => `#${number}`).join(", ")}.` });
	const kindOf = ({ number, status, body }: Overdue) => {
		if (status === "Refined") return hasQuestion(body) ? "refining" : "approve";
		return questionOf(number) ? "question" : "stopped";
	};
	// One pull request has all that is in Review.
	const inReview = overdue.filter(({ status }) => status === "Review").map(({ number }) => number);
	const others = overdue.filter(({ status }) => status !== "Review").map((ticket) => news(kindOf(ticket), [ticket.number], linkOf(ticket.number)));
	return inReview.length ? [...others, news(pullRequest?.state === "failed" ? "stopped" : "test", inReview, pullRequestLink)] : others;
}

function fitted({ ways, toDo, link }: Content, words: number): string {
	const room = words - countWords(toDo);
	const what = ways.find((way) => countWords(way) <= room) ?? cutTo(ways.at(-1)!, room);
	return [what, toDo, link].join("\n");
}

/** What there is to read, and what the keeper proposes, comes together. */
const subjectOf = ({ kind, id }: Item) => (kind === "approve" || kind === "proposal" ? kind : `${kind} ${id}`);

export function briefsOf(items: Item[], facts: Facts): Brief[] {
	return Object.values(Object.groupBy(items, subjectOf)).flatMap((about) => {
		const content = contentOf(about!, facts);
		// A question that is not in the ticket any more has its answer.
		if (!content) return [];
		const forHost = about![0].kind === "proposal" ? about!.map(withTickets).join("\n") : undefined;
		const asked = about![0].kind === "approve" ? { toApprove: joined(about!) } : undefined;
		return [{ text: fitted(content, facts.words), items: about!, ...(forHost && { forHost }), ...(asked && { asked }) }];
	});
}
