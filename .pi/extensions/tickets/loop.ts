// Build, CI, review, and what comes after a red CI or a review that is not good.
import type { Answer, RedAnswer, Waiting } from "./ci.ts";
import { BUILD_PROMPT } from "./profiles.ts";
import { findingsText, isSerious, type Finding } from "./rules.ts";

export type Loop = {
	/** The reviews in a row that were not good. */
	failed: number;
	/** The times in a row that CI was red for this builder. */
	red?: number;
	/** A new builder, one difficulty higher, has the ticket. */
	harder?: boolean;
	/** CI was green, so it goes on with the review. */
	atReview?: boolean;
	/** What all reviews found. */
	found: Finding[];
	/** What the builder has to solve now. */
	open: Finding[];
	/** What CI found, when it was red. */
	mistakes?: string;
	/** The last try of CI that was red. */
	lastRed?: { commit: string; run: number; attempt: number };
	/** Why a script refused the work of the builder. */
	refused?: string[];
	/** The ticket does not go together with the branch that it goes into. */
	comeBack?: { why: string; branch: string; wanted: string };
	/** What CI said is green, it can go into `dev`. */
	tested?: Waiting;
};

export const newLoop = (): Loop => ({ failed: 0, found: [], open: [] });

const FAILED_FOR_HARDER = 2;
const FAILED_FOR_CHOICE = 3;

type Steps = { build(): Promise<void>; review(): Promise<Finding[]>; reviewed(found: Finding[]): Promise<void>; save(): Promise<void> };

/** Reviews what CI said is green, and builds when there is something to build. "ci": CI has to answer first. "choose": only the user can say how it goes on. */
export async function buildAndReview(loop: Loop, { build, review, reviewed, save }: Steps): Promise<"ci" | "good" | "choose"> {
	if (loop.atReview) {
		const found = await review();
		loop.atReview = false;
		loop.found.push(...found);
		loop.open = found.filter(isSerious);
		loop.failed = loop.open.length ? loop.failed + 1 : 0;
		if (loop.failed === FAILED_FOR_HARDER) loop.harder = true;
		await reviewed(found);
		await save();
		if (!loop.open.length) return "good";
		if (loop.failed >= FAILED_FOR_CHOICE) return "choose";
	}
	await build();
	await save();
	return "ci";
}

type Work = { build(): Promise<void>; wrong(): Promise<string[]>; save(): Promise<void>; goesBack(refused: string[]): Promise<void> };

/** What a script refuses goes back to the builder once. Gives what is still wrong after that. */
export async function buildUntilRight(loop: Loop, { build, wrong, save, goesBack }: Work): Promise<string[]> {
	const buildOnce = async () => {
		await build();
		const refused = await wrong();
		loop.refused = refused.length ? refused : undefined;
		await save();
		return refused;
	};
	const refused = await buildOnce();
	if (!refused.length) return [];
	await goesBack(refused);
	return buildOnce();
}

/** "start": the commit that the ticket started from has to be tested. "elsewhere": it is not the ticket, what failed also fails without it. */
export type AfterCi = { next: "green" | "red" | "retry" | "start" | "elsewhere" | "broken" | "choose"; waiting?: Waiting };

/** The tests that failed on this commit and now pass, each of them once. */
export function unreliableTests({ failed = [], passed = [] }: Waiting, answer: Answer): string[] {
	if (answer.kind === "broken") return [];
	return failed.filter((test) => !passed.includes(test) && (answer.kind === "green" || answer.passed.includes(test)));
}

/** An answer is used once: nothing waits for it after this, unless CI is asked to try again. */
export function useAnswer(loop: Loop, waiting: Waiting, answer: Answer, redBeforeNewBuilder: number): AfterCi {
	if (answer.kind === "broken")
		return waiting.retried ? { next: "broken" } : { next: "retry", waiting: { ...waiting, used: answer.attempt, retried: true } };
	if (waiting.before) return useStart(loop, waiting.before, answer, redBeforeNewBuilder);
	if (answer.kind === "green") {
		loop.red = 0;
		loop.mistakes = undefined;
		loop.lastRed = undefined;
		loop.tested = waiting;
		loop.atReview = !waiting.isReviewed;
		return { next: "green" };
	}
	const failed = waiting.failed ?? [];
	const isNew = (test: string) => !failed.includes(test);
	if (answer.failed.some(isNew)) {
		const passed = [...(waiting.passed ?? []), ...unreliableTests(waiting, answer)];
		return { next: "retry", waiting: { ...waiting, used: answer.attempt, failed: [...failed, ...answer.failed.filter(isNew)], passed } };
	}
	if (answer.failed.length) return { next: "start" };
	return useRed(loop, waiting, answer, redBeforeNewBuilder);
}

/** `red` is what CI said about the ticket, `answer` what it says about the commit that the ticket started from. */
function useStart(loop: Loop, { waiting, answer: red }: NonNullable<Waiting["before"]>, answer: Answer, redBeforeNewBuilder: number): AfterCi {
	const elsewhere = answer.kind === "red" ? red.failed.filter((test) => answer.failed.includes(test)) : [];
	if (elsewhere.length === red.failed.length) {
		loop.mistakes = undefined;
		loop.lastRed = { commit: waiting.commit, run: red.run, attempt: red.attempt };
		return { next: "elsewhere" };
	}
	const after = useRed(loop, waiting, red, redBeforeNewBuilder);
	if (elsewhere.length) loop.mistakes = `These also fail without your ticket, leave them as they are: ${elsewhere.join(", ")}.\n\n${red.mistakes}`;
	return after;
}

function useRed(loop: Loop, waiting: Waiting, answer: RedAnswer, redBeforeNewBuilder: number): AfterCi {
	loop.red = (loop.red ?? 0) + 1;
	loop.mistakes = answer.mistakes;
	loop.lastRed = { commit: waiting.commit, run: answer.run, attempt: answer.attempt };
	loop.atReview = false;
	if (waiting.into) {
		const { branch, commit } = waiting.into;
		loop.comeBack = { why: `CI is red with your branch in ${branch}.`, branch, wanted: commit };
	}
	if (loop.red < redBeforeNewBuilder) return { next: "red" };
	if (loop.harder) return { next: "choose" };
	loop.harder = true;
	loop.red = 0;
	return { next: "red" };
}

/** CI does not start by itself for a commit it already had. Without `again` its old red would count as a new one. */
export function waitFor({ lastRed }: Loop, commit: string, branch: string): { waiting: Waiting; again?: number } {
	if (lastRed?.commit !== commit) return { waiting: { commit, branch } };
	return { waiting: { commit, branch, used: lastRed.attempt }, again: lastRed.run };
}

export function builderPrompt({ failed, red, harder, open, mistakes, comeBack, refused }: Loop, start: string): string {
	if (refused) return `A script refused your work. Solve this. TICKET.md can have changed.\n\n${refused.join("\n")}`;
	const another = `${BUILD_PROMPT}\n\nAnother builder made the commits in ${start}..HEAD, and it is not right yet.`;
	const found = open.length ? `The reviewer found this. Solve it, or show with a test that it is right as it is, and commit. TICKET.md can have changed.\n\n${findingsText(open)}` : "";
	if (mistakes || comeBack) {
		const back = comeBack ? `${comeBack.why} Merge ${comeBack.branch} into your branch, solve this, and commit. TICKET.md can have changed.` : "CI is red. Solve this, and commit. TICKET.md can have changed.";
		const solve = [back, mistakes].filter(Boolean).join("\n\n");
		// Only a builder that is new has not heard what the reviewer found.
		return harder && !red && mistakes ? [another, solve, found].filter(Boolean).join("\n\n") : solve;
	}
	if (!open.length) return BUILD_PROMPT;
	return failed === FAILED_FOR_HARDER ? `${another} ${found}` : found;
}

export const featureReviewPrompt = (start: string, before: Finding[]): string =>
	reviewPrompt(start, before, "the feature in TICKET.md as a whole, all commits together", " Every ticket had its own review. In `ticket_result`, add what the feature does as a whole, and what the user has to try that the tickets do not say.");

export function reviewPrompt(start: string, before: Finding[], what = "TICKET.md", more = ""): string {
	const prompt = `Review ${what}, the commits in ${start}..HEAD. Only judge, change nothing.${more}`;
	if (!before.length) return prompt;
	return `${prompt}\n\nEarlier reviews found this. Check that it is solved, and that nothing else broke. Each has its ticket or went back to the builder, so do not report again what is medium or low.\n\n${findingsText(before)}`;
}
