// The comments under a ticket: one for each step, which is never changed.
import { AGENT_MARK, countWords, cutTo, personal } from "./rules.ts";

export type Step = { name: string; text: string; anyLength?: boolean };

const COMMENT_WORDS = 80;

const paragraphs = (...texts: string[]) => texts.filter(Boolean).join("\n\n");
const inSession = (sessions: string) => (sessions ? `Session: ${sessions}.` : "");

/** What a script puts together can be long, then the part that varies is cut. */
function fitted(name: string, text: string, ...after: string[]): Step {
	const room = COMMENT_WORDS - countWords([name, ...after].join(" "));
	return { name, text: paragraphs(cutTo(text, room), ...after) };
}

export const started = (model: string, sessions: string): Step => ({ name: "Started", text: paragraphs(`The builder, with \`${model}\`.`, inSession(sessions)) });

export const built = (update: string | undefined, sessions: string): Step => ({ name: "Built", text: paragraphs(update ?? "The builder gave no update.", inSession(sessions)) });

export function testFailed(tests: string[], sessions: string): Step {
	const what = tests.length ? `Failed in CI: ${tests.map((test) => `\`${test}\``).join(", ")}.` : "CI is red, without a test that failed by name.";
	return fitted("Test failed", what, "It goes back to the builder.", inSession(sessions));
}

export const reviewedGood = (said: string, sessions: string): Step => ({ name: "Reviewed, good", text: paragraphs(said, inSession(sessions)), anyLength: true });

export const sentBack = (said: string, sessions: string): Step => ({ name: "Reviewed, sent back", text: paragraphs(said, inSession(sessions)), anyLength: true });

export const anotherBuilder = (why: string, difficulty: string, model: string, sessions: string): Step =>
	fitted("Another builder", why, `It is built as ${difficulty}, with \`${model}\`.`, inSession(sessions));

export const stoppedAt = (why: string, toDo: string, sessions: string): Step => fitted("Stopped", why.charAt(0).toUpperCase() + why.slice(1), toDo, inSession(sessions));

export const goesOn = (chosen: string, sessions: string): Step => ({ name: "Goes on", text: paragraphs(chosen.trim(), inSession(sessions)) });

export const approvedInChat = (sentence: string, sessions: string): Step => ({ name: "Approved", text: paragraphs(`Your yes in the chat: "${sentence.trim()}"`, inSession(sessions)), anyLength: true });

export const waits = (other: number, part: string, sessions: string): Step => fitted("Waits", `For #${other}: ${part}`, inSession(sessions));

export const inDev = (sessions: string): Step => ({ name: "In dev", text: paragraphs("It goes to `main` with a pull request that you merge.", inSession(sessions)) });

export const orderWasWrong = (files: string[], sessions: string): Step =>
	fitted("The order was wrong", `It collides with another ticket in ${files.join(", ")}.`, "It goes back to the builder.", inSession(sessions));

export const wentOn = (words: string, sessions: string): Step => fitted("Went on by itself", words, inSession(sessions));

const visible = ({ name, text }: Step) => `**${name}**\n\n${text}`;

export const commentOf = (step: Step) => paragraphs(visible(step), AGENT_MARK);

export function wrongComment(step: Step): string | undefined {
	const words = countWords(visible(step));
	if (!step.anyLength && words > COMMENT_WORDS) return `The comment would have ${words} words, at most ${COMMENT_WORDS} are allowed. Write it shorter.`;
	return personal(step.text);
}

/** `once` names a step that can be reached again after a restart. Gives the names of those that are told. */
export async function tellStep(step: Step, told: string[], post: (body: string) => Promise<unknown>, once?: string): Promise<string[]> {
	if (once && told.includes(once)) return told;
	const wrong = wrongComment(step);
	if (wrong) throw new Error(wrong);
	await post(commentOf(step));
	return once ? [...told, once] : told;
}
