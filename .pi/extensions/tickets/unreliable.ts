// A test that fails and then passes on the same commit. Each has one bug, that says how often it happened.
// It goes to Next without the user, so that the test is solved or removed soon.
import { isForLater, type Status, TITLE_CHARACTERS } from "./rules.ts";

export type Bug = { number: number; title: string; body: string; status: string };

const COUNT = /^Failed and then passed \d+ times?, with (.*)\.$/m;

const countLine = (tickets: number[]) => `Failed and then passed ${tickets.length} ${tickets.length === 1 ? "time" : "times"}, with ${tickets.map((number) => `#${number}`).join(", ")}.`;

function withTicket(body: string, ticket: number): string {
	const [line, before] = body.match(COUNT) ?? [];
	if (!line) return `${body.trim()}\n\n${countLine([ticket])}`;
	const tickets = [...before.matchAll(/#(\d+)/g)].map(([, number]) => Number(number));
	return body.replace(line, countLine([...tickets, ticket]));
}

const names = ({ title, body }: Bug, test: string) => {
	const name = new RegExp(`(?<!\\w)${test.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`);
	return name.test(title) || name.test(body);
};

export type Bugs = {
	open(): Promise<Bug[]>;
	make(title: string, body: string, column: Status): Promise<number>;
	write(number: number, body: string): Promise<void>;
	move(number: number, column: Status): Promise<void>;
};

/** An open bug that names the test is about it, also when an agent found it. Gives the number of the bug. */
export async function noteUnreliable(test: string, ticket: number, { open, make, write, move }: Bugs): Promise<number> {
	const bug = (await open()).find((bug) => names(bug, test));
	if (bug) {
		await write(bug.number, withTicket(bug.body, ticket));
		// Further on, moving it back would undo what the user approved.
		if (isForLater(bug)) await move(bug.number, "Next");
		return bug.number;
	}
	const text = `The test \`${test}\` is unreliable: it failed, and passed when CI tried the same commit again. Solve the test, or remove it when you find no mistake in our code.`;
	return make(`Unreliable test: ${test}`.slice(0, TITLE_CHARACTERS), withTicket(text, ticket), "Next");
}
