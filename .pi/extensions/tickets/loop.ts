// Build, review, and what comes after a review that is not good.
import { BUILD_PROMPT } from "./profiles.ts";
import { findingsText, isSerious, type Finding } from "./rules.ts";

export type Loop = {
	/** The reviews in a row that were not good. */
	failed: number;
	/** A new builder, one difficulty higher, has the ticket. */
	harder?: boolean;
	/** The builder is done, so a ticket that stopped goes on with the review. */
	atReview?: boolean;
	/** What all reviews found. */
	found: Finding[];
	/** What the builder has to solve now. */
	open: Finding[];
};

export const newLoop = (): Loop => ({ failed: 0, found: [], open: [] });

const FAILED_FOR_HARDER = 2;
const FAILED_FOR_CHOICE = 3;

type Steps = { build(): Promise<void>; review(): Promise<Finding[]>; save(): Promise<void> };

/** Gives "choose" when only the user can say how it goes on. */
export async function buildAndReview(loop: Loop, { build, review, save }: Steps): Promise<"good" | "choose"> {
	while (true) {
		if (!loop.atReview) {
			await build();
			loop.atReview = true;
			await save();
		}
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
}

export function builderPrompt({ failed, open }: Loop, start: string): string {
	if (!open.length) return BUILD_PROMPT;
	const found = `The reviewer found this. Solve it, or show with a test that it is right as it is, and commit. TICKET.md can have changed.\n\n${findingsText(open)}`;
	return failed === FAILED_FOR_HARDER ? `${BUILD_PROMPT}\n\nAnother builder made the commits in ${start}..HEAD, and it is not right yet. ${found}` : found;
}

export const featureReviewPrompt = (start: string, before: Finding[]): string =>
	reviewPrompt(start, before, "the feature in TICKET.md as a whole, all commits together", " Every ticket had its own review. In `ticket_result`, add what the feature does as a whole, and what the user has to try that the tickets do not say.");

export function reviewPrompt(start: string, before: Finding[], what = "TICKET.md", more = ""): string {
	const prompt = `Review ${what}, the commits in ${start}..HEAD. Only judge, change nothing.${more}`;
	if (!before.length) return prompt;
	return `${prompt}\n\nEarlier reviews found this. Check that it is solved, and that nothing else broke. Each has its ticket or went back to the builder, so do not report again what is medium or low.\n\n${findingsText(before)}`;
}
