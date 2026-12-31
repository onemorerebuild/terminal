// Build, CI, review, and what comes after a red CI or a review that is not good.
import type { Answer, Waiting } from "./ci.ts";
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
	/** The ticket could not be put in its feature. */
	comeBack?: { why: string; feature: string; wanted: string };
};

export const newLoop = (): Loop => ({ failed: 0, found: [], open: [] });

const FAILED_FOR_HARDER = 2;
const FAILED_FOR_CHOICE = 3;

type Steps = { build(): Promise<void>; review(): Promise<Finding[]>; save(): Promise<void> };

/** Reviews what CI said is green, and builds when there is something to build. "ci": CI has to answer first. "choose": only the user can say how it goes on. */
export async function buildAndReview(loop: Loop, { build, review, save }: Steps): Promise<"ci" | "good" | "choose"> {
	if (loop.atReview) {
		const found = await review();
		loop.atReview = false;
		loop.found.push(...found);
		loop.open = found.filter(isSerious);
		loop.failed = loop.open.length ? loop.failed + 1 : 0;
		if (loop.failed === FAILED_FOR_HARDER) loop.harder = true;
		await save();
		if (!loop.open.length) return "good";
		if (loop.failed >= FAILED_FOR_CHOICE) return "choose";
	}
	await build();
	await save();
	return "ci";
}

export type AfterCi = { next: "green" | "red" | "retry" | "broken" | "choose"; waiting?: Waiting };

/** An answer is used once: nothing waits for it after this, unless CI is asked to try again. */
export function useAnswer(loop: Loop, waiting: Waiting, answer: Answer, redBeforeNewBuilder: number): AfterCi {
	if (answer.kind === "broken")
		return waiting.retried ? { next: "broken" } : { next: "retry", waiting: { ...waiting, used: answer.attempt, retried: true } };
	if (answer.kind === "green") {
		loop.red = 0;
		loop.mistakes = undefined;
		loop.lastRed = undefined;
		// What is green with its feature was reviewed before that.
		loop.atReview = !waiting.into;
		return { next: "green" };
	}
	loop.red = (loop.red ?? 0) + 1;
	loop.mistakes = answer.mistakes;
	loop.lastRed = { commit: waiting.commit, run: answer.run, attempt: answer.attempt };
	loop.atReview = false;
	if (waiting.into) {
		const { feature, commit } = waiting.into;
		loop.comeBack = { why: `CI is red with your branch in ${feature}.`, feature, wanted: commit };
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

export function builderPrompt({ failed, red, harder, open, mistakes, comeBack }: Loop, start: string): string {
	const another = `${BUILD_PROMPT}\n\nAnother builder made the commits in ${start}..HEAD, and it is not right yet.`;
	const found = open.length ? `The reviewer found this. Solve it, or show with a test that it is right as it is, and commit. TICKET.md can have changed.\n\n${findingsText(open)}` : "";
	if (mistakes || comeBack) {
		const back = comeBack ? `${comeBack.why} Merge ${comeBack.feature} into your branch, solve this, and commit. TICKET.md can have changed.` : "CI is red. Solve this, and commit. TICKET.md can have changed.";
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
