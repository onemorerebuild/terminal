// What a ticket does now, from its flow and what happened so far. It only decides, and knows no step by name.
import { DONE, type Flow, USER, WAIT } from "./agreement.ts";
import type { InColumn, Known } from "./board.ts";
import type { Run, Ticket } from "./memory.ts";

export type Place = InColumn | "out" | "closed" | "deleted";

export type Decision =
	| { do: "nothing"; because?: string }
	| { do: "start" | "start again" | "go on" | "finish" }
	| { do: "move"; to: string }
	| { do: "give to user"; why: string };

const NOTHING: Decision = { do: "nothing" };

export function placeOf(number: number, { inColumn, known }: { inColumn: InColumn[]; known: Known[] }): Place {
	const asked = known.find((ticket) => ticket.number === number);
	if (asked && "deleted" in asked) return "deleted";
	if (asked?.closed) return "closed";
	return inColumn.find((ticket) => ticket.number === number) ?? "out";
}

export const nextTry = (runs: Run[], step: string) => runs.filter((run) => run.step === step).length + 1;

/** The run whose outcome sent the ticket to this step. Tries after it were only stopped and let go on. */
export const sentBy = (flow: Flow, runs: Run[], step: string) =>
	runs.findLast((run) => run.outcome !== null && flow.steps[run.step].next[run.outcome] === step);

/** At a regular look a step that gave `wait` looks again. */
export function decide(ticket: Ticket, flow: Flow, runs: Run[], place: Place, isRegularLook: boolean): Decision {
	if (ticket.state === "done") return NOTHING;
	if (place === "deleted") return { do: "nothing", because: whyNotStart(place) };
	if (ticket.state === "user") return isBack(ticket, place) ? { do: "go on" } : NOTHING;
	const run = runs.find((run) => run.step === ticket.step && run.try === ticket.try);
	if (!run) return beforeStart(ticket, flow, runs, place);
	if (run.ended === null) return NOTHING;
	if (run.outcome === null) return withoutResult(run, place);
	if (run.outcome === WAIT) return isRegularLook ? again(run, place) : { do: "nothing", because: whyNotAgain(run, place) };
	return afterOutcome(run, flow);
}

/** When it was put in the column, if it is there. */
export const placedAt = (place: Place): string | null => (typeof place === "object" ? place.since : null);

const isBack = ({ placed }: Ticket, place: Place) => placedAt(place) !== null && placedAt(place) !== placed;

function beforeStart(ticket: Ticket, flow: Flow, runs: Run[], place: Place): Decision {
	const { at_most = Infinity } = flow.steps[ticket.step];
	// A try that the user gave may go over it.
	if (ticket.try > at_most && ticket.answer === null) {
		const from = sentBy(flow, runs, ticket.step)!;
		return { do: "give to user", why: `The step \`${ticket.step}\` was already tried ${ticket.try - 1} times, and ${gave(from)}` };
	}
	const because = whyNotStart(place);
	return because ? { do: "nothing", because } : { do: "start" };
}

function withoutResult(run: Run, place: Place): Decision {
	if (run.gone < 2) return again(run, place);
	return { do: "give to user", why: `The step \`${run.step}\` stopped twice without a result. What it said is in \`runs/${run.ticket}/${run.step}-${run.try}/log\`, in the folder of the engine.` };
}

function again(run: Run, place: Place): Decision {
	const because = whyNotAgain(run, place);
	return because ? { do: "nothing", because } : { do: "start again" };
}

function afterOutcome(run: Run, { steps }: Flow): Decision {
	const to = steps[run.step].next[run.outcome!];
	if (to === DONE) return { do: "finish" };
	if (to === undefined) return { do: "give to user", why: `The flow does not know where to go from here: ${gave(run)}` };
	return to === USER ? { do: "give to user", why: gave(run) } : { do: "move", to };
}

const gave = ({ step, outcome, text }: Run) => `the step \`${step}\` gave \`${outcome}\`:\n\n${text}`;

/** Gives what a new try waits for. */
export function whyNotStart(place: Place): string | undefined {
	if (place === "deleted") return "nothing, GitHub does not have it any more";
	if (place === "closed") return "nothing, it is closed";
	if (place === "out") return "you to put it back in the column";
	if ("refused" in place) return `a repair of the ticket: ${place.refused}`;
}

/** A start of a try that goes on and was not gone, can only have given `wait`. */
const hasWaited = ({ starts, gone }: Run) => starts > gone;

/** The ticket was right when this try began, so only its place counts. A closed one is looked at to see its merge. */
const whyNotAgain = (run: Run, place: Place) => (place === "out" || (place === "closed" && !hasWaited(run)) ? whyNotStart(place) : undefined);
