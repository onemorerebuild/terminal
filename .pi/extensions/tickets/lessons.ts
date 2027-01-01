// A mistake that comes back becomes a proposal for a skill or a linter, which the keeper makes.
import * as fs from "node:fs";
import * as path from "node:path";
import { command } from "./github.ts";
import type { NumberedLine } from "./progress.ts";

/** The pitfall of a mistake that has no name yet. */
export const NEW = "new";
const DAY = 24 * 60 * 60_000;

/** The names of the pitfalls, each with the skills that have its rule. */
export type Pitfalls = Map<string, string[]>;

export function readPitfalls(root: string): Pitfalls {
	const list = fs.readFileSync(path.join(root, ".pi/team/skills/pitfalls.md"), "utf8");
	return new Map([...list.matchAll(/^\| ([a-z][a-z-]*) \| (.+) \|$/gm)].map(([, name, skills]) => [name, skills.split(", ")]));
}

/** When the rule of each pitfall was added, as git knows it. */
export async function ruleDates(root: string, pitfalls: Pitfalls): Promise<Map<string, number>> {
	const dates = await Promise.all(
		[...pitfalls].map(async ([name, skills]) => {
			const rules = skills.map((skill) => `.pi/team/skills/${skill}/rules/${name}.md`);
			const added = await command("git", ["log", "-1", "--diff-filter=A", "--format=%aI", "--", ...rules], root);
			return [name, Date.parse(added)] as const;
		}),
	);
	return new Map(dates);
}

/** The pitfalls whose proposal is still open. `open` are the numbers of the open tickets. */
const proposed = (lines: NumberedLine[], open: number[]) => new Map(lines.filter((line) => line.proposes && open.includes(line.ticket)).map((line) => [line.pitfall!, line.ticket]));

/** A later review of a ticket tells again what is not solved yet, that is not a second time. */
function times(findings: NumberedLine[]): NumberedLine[] {
	const reviews = Map.groupBy(findings, (line) => (line.skill ? `${line.number}` : `${line.ticket} ${line.pitfall}`));
	return [...reviews.values()].flatMap((told) => [...Map.groupBy(told, (line) => line.message?.session).values()].reduce((most, next) => (next.length > most.length ? next : most)));
}

/** The mistakes of one pitfall that no proposal has yet. */
function notProposed(lines: NumberedLine[], pitfall: string): NumberedLine[] {
	const had = new Set(lines.flatMap((line) => line.proposes ?? []));
	const mistakes = lines.filter((line) => line.pitfall === pitfall && !line.proposes && !had.has(line.number));
	// Two without a name can be different mistakes, only the keeper sees that.
	return pitfall === NEW ? mistakes : times(mistakes);
}

/** What the keeper gets: the mistakes of each pitfall that came back. Which of the new ones are the same, the keeper sees. */
export function comeBack(lines: NumberedLine[], open: number[], after: number): { pitfall: string; mistakes: NumberedLine[] }[] {
	const waiting = proposed(lines, open);
	return [...new Set(lines.flatMap((line) => line.pitfall ?? []))]
		.filter((pitfall) => pitfall === NEW || !waiting.has(pitfall))
		.map((pitfall) => ({ pitfall, mistakes: notProposed(lines, pitfall) }))
		.filter(({ mistakes }) => mistakes.length >= after);
}

/** A proposal counts as coming up, so that one that the user turned down does not return right away. */
export function unusedRules(lines: NumberedLine[], added: Map<string, number>, open: number[], days: number, now: number): string[] {
	const waiting = proposed(lines, open);
	const cameUp = (name: string) => Math.max(added.get(name)!, ...lines.filter((line) => line.pitfall === name).map((line) => Date.parse(line.at)));
	return [...added.keys()].filter((name) => !waiting.has(name) && now - cameUp(name) >= days * DAY);
}

export const mistakeText = ({ ticket, where, words }: NumberedLine) => `#${ticket}${where ? ` ${where}` : ""}: ${words}`;

/** The part of the task of the keeper about mistakes, with what it has to know to propose. */
export function lessonsText(lines: NumberedLine[], pitfalls: Pitfalls, added: Map<string, number>, open: number[], { after, days }: { after: number; days: number }, now: number): string {
	const skillsOf = (pitfall: string) => pitfalls.get(pitfall)?.join(", ");
	const back = comeBack(lines, open, after).map(({ pitfall, mistakes }) => {
		const head = pitfall === NEW ? `Without a name. Propose only those of which you see that at least ${after} are the same mistake, when you doubt you leave them apart. What a later review of a ticket only tells again is one time:` : `${pitfall} (${skillsOf(pitfall)}):`;
		const show = (line: NumberedLine) => `- line ${line.number}, ${mistakeText(line)}${line.skill ? ` (given back by a builder, a mistake for the skill ${line.skill})` : ""}`;
		return [head, ...mistakes.map(show)].join("\n");
	});
	const unused = unusedRules(lines, added, open, days, now).map((name) => `- ${name} (${skillsOf(name)})`);
	const waiting = [...proposed(lines, open)].map(([pitfall, ticket]) => `- #${ticket} for ${pitfall}`);
	return [
		back.length && `These mistakes came back. Make one proposal for each with ticket_lesson: a linter when a program can catch it, else a rule in the skill that it belongs to.\n\n${back.join("\n\n")}`,
		unused.length && `These rules did not come up for ${days} days. Propose with ticket_lesson to remove them:\n${unused.join("\n")}`,
		"Also propose with ticket_lesson to remove a rule that a linter took over.",
		waiting.length && `These proposals are open already, make no second one:\n${waiting.join("\n")}`,
	]
		.filter(Boolean)
		.join("\n\n");
}

export type Lesson = { pitfall: string; lines?: number[] };

/** The mistakes that a proposal is about. A named pitfall has all of them, of the new ones the keeper says which. */
export function mistakesOf(lines: NumberedLine[], { pitfall, lines: chosen = [] }: Lesson): NumberedLine[] {
	const mistakes = notProposed(lines, pitfall);
	return pitfall === NEW ? mistakes.filter((line) => chosen.includes(line.number)) : mistakes;
}

export function wrongLesson(lines: NumberedLine[], pitfalls: Pitfalls, open: number[], lesson: Lesson, after: number): string | undefined {
	const { pitfall, lines: chosen = [] } = lesson;
	if (pitfall !== NEW) {
		if (!pitfalls.has(pitfall)) return `There is no pitfall ${pitfall}.`;
		const ticket = proposed(lines, open).get(pitfall);
		return ticket === undefined ? undefined : `#${ticket} is open for ${pitfall} already.`;
	}
	const found = mistakesOf(lines, lesson).map((line) => line.number);
	const other = chosen.filter((number) => !found.includes(number));
	if (other.length) return `Not a new mistake without a proposal: line ${other.join(", ")}.`;
	if (found.length < after) return `A proposal needs the same mistake ${after} times, give those lines.`;
}
