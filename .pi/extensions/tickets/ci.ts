// What CI says about a commit that was pushed.

/** A commit that CI has to answer for. */
export type Waiting = {
	commit: string;
	branch: string;
	/** The last try of CI whose answer was used. */
	used?: number;
	/** CI itself failed, and was asked to try again. */
	retried?: boolean;
	/** The commit is the ticket merged with this commit of `branch`. */
	into?: { branch: string; commit: string };
	/** The review was good, and after that only `dev` changed. */
	isReviewed?: boolean;
	/** The tests that failed on this commit, each is tried once more. */
	failed?: string[];
	/** Those of them that passed when they were tried again. */
	passed?: string[];
	/** The commit is the one that a ticket started from, to see if what failed with the ticket also fails without it. */
	before?: { waiting: Waiting; answer: RedAnswer };
};

/** `test.yml` starts nothing at the push of a feature, only for its pull request. */
export const eventOfCi = (branch: string) => (branch.startsWith("feature/") ? "pull_request" : "push");

/** The branch to push so that a test starts. A feature whose pull request gets none is tested beside it. */
export const branchForCi = (branch: string, isTestedByPullRequest: boolean) =>
	eventOfCi(branch) === "push" || isTestedByPullRequest ? branch : `ticket/${branch.replace("/", "-")}`;

/** Made by `branchForCi` only for CI, so nothing else keeps it. */
export const isBesideFeature = (branch: string) => branch.startsWith("ticket/feature-");

export type Run = { databaseId: number; status: string; conclusion: string; attempt: number };

type Try = { run: number; attempt: number };
export type RedAnswer = Try & { kind: "red"; mistakes: string } & Tests;
export type Answer = (Try & { kind: "green" }) | (Try & { kind: "broken" }) | RedAnswer;

export type Ci = { runOf(waiting: Waiting): Promise<Run | undefined>; logOf(run: number): Promise<string> };

/** Gives nothing while there is no answer that was not used yet. */
export async function answerOf(waiting: Waiting, { runOf, logOf }: Ci): Promise<Answer | undefined> {
	const found = await runOf(waiting);
	if (found?.status !== "completed" || found.attempt <= (waiting.used ?? 0)) return;
	const of = { run: found.databaseId, attempt: found.attempt };
	if (found.conclusion === "success") return { ...of, kind: "green" };
	// A runner that is lost leaves no log.
	const log = found.conclusion === "failure" ? await logOf(found.databaseId).catch(() => "") : "";
	const mistakes = mistakesIn(log);
	// Without a mistake of the code, such as a network that is gone, there is nothing for a builder.
	return mistakes ? { ...of, kind: "red", mistakes, ...testsIn(log) } : { ...of, kind: "broken" };
}

/** `gh` puts the job, the step and the time before each line. */
const PREFIX = /^[^\t]*\t[^\t]*\t\S+Z ?/;
const COLOUR = /\x1b\[[0-9;]*m/g;

const linesOf = (log: string) => log.split("\n").map((line) => line.replace(PREFIX, "").replace(COLOUR, "").trimEnd());

type Tests = { failed: string[]; passed: string[] };

const RUST_RESULT = /^\s*test (?:\w+::)*(\w+)(?: - should panic)? \.\.\. (ok|FAILED)$/;
const NODE_RESULT = /^\s*([✔✖]) (.+) \([\d.]+ms\)$/;

/** The names of the tests, without the module of a Rust test. */
export function testsIn(log: string): Tests {
	const failed = new Set<string>();
	const passed = new Set<string>();
	for (const line of linesOf(log)) {
		const [, rust, result] = line.match(RUST_RESULT) ?? [];
		if (rust) (result === "ok" ? passed : failed).add(rust);
		const [, mark, node] = line.match(NODE_RESULT) ?? [];
		if (node) (mark === "✔" ? passed : failed).add(node);
	}
	return { failed: [...failed], passed: [...passed] };
}

type Block = { starts: RegExp; ends: (line: string) => boolean };

const CARGO_ERROR: Block = { starts: /^\s*(error(\[\w+\])?|Caused by):/, ends: (line) => !line.trim() };
const RUST_TEST: Block = { starts: /^\s*---- .+ ----$/, ends: (line) => /^\s*test result:/.test(line) };
const NODE_TEST: Block = { starts: /✖ failing tests:/, ends: (line) => /Running tests|Tests failed/.test(line) };

/** The part of the log with the mistakes of the code. */
export function mistakesIn(log: string): string {
	const lines = linesOf(log);
	const cargoFailed = lines.some((line) => /^\s*error: (could not compile|test failed)/.test(line));
	const blocks = [RUST_TEST, NODE_TEST, ...(cargoFailed ? [CARGO_ERROR] : [])];
	const kept: string[] = [];
	let open: Block | undefined;
	for (const line of lines) {
		open ??= blocks.find(({ starts }) => starts.test(line));
		if (!open) continue;
		kept.push(line);
		if (open.ends(line)) open = undefined;
	}
	return kept.join("\n").trim();
}
