// What CI says about a commit that was pushed.

/** A commit that CI has to answer for. */
export type Waiting = {
	commit: string;
	branch: string;
	/** The last try of CI whose answer was used. */
	used?: number;
	/** CI itself failed, and was asked to try again. */
	retried?: boolean;
	/** The commit is the ticket merged with this commit of its feature. */
	into?: { feature: string; commit: string };
};

export type Run = { databaseId: number; status: string; conclusion: string; attempt: number };

export type Answer = { run: number; attempt: number } & ({ kind: "green" } | { kind: "red"; mistakes: string } | { kind: "broken" });

export type Ci = { runOf(waiting: Waiting): Promise<Run | undefined>; logOf(run: number): Promise<string> };

/** Gives nothing while there is no answer that was not used yet. */
export async function answerOf(waiting: Waiting, { runOf, logOf }: Ci): Promise<Answer | undefined> {
	const found = await runOf(waiting);
	if (found?.status !== "completed" || found.attempt <= (waiting.used ?? 0)) return;
	const of = { run: found.databaseId, attempt: found.attempt };
	if (found.conclusion === "success") return { ...of, kind: "green" };
	// A runner that is lost leaves no log.
	const mistakes = found.conclusion === "failure" ? mistakesIn(await logOf(found.databaseId).catch(() => "")) : "";
	// Without a mistake of the code, such as a network that is gone, there is nothing for a builder.
	return mistakes ? { ...of, kind: "red", mistakes } : { ...of, kind: "broken" };
}

/** `gh` puts the job, the step and the time before each line. */
const PREFIX = /^[^\t]*\t[^\t]*\t\S+Z ?/;
const COLOUR = /\x1b\[[0-9;]*m/g;

type Block = { starts: RegExp; ends: (line: string) => boolean };

const CARGO_ERROR: Block = { starts: /^\s*(error(\[\w+\])?|Caused by):/, ends: (line) => !line.trim() };
const RUST_TEST: Block = { starts: /^\s*---- .+ ----$/, ends: (line) => /^\s*test result:/.test(line) };
const NODE_TEST: Block = { starts: /✖ failing tests:/, ends: (line) => /Running tests|Tests failed/.test(line) };

/** The part of the log with the mistakes of the code. */
export function mistakesIn(log: string): string {
	const lines = log.split("\n").map((line) => line.replace(PREFIX, "").replace(COLOUR, "").trimEnd());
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
