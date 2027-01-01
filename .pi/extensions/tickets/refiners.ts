// Which refiners work now, and on what. It is in the file of the queue, which one process changes at a time.
import type { Queue } from "./queue.ts";
import { names, type Ticket } from "./rules.ts";

/** A process with the refiner of a comment, or with a round: the refiner and the checker, and then the planner. */
export type Refiner = {
	pid: number;
	tickets: number[];
	step: "refine" | "plan";
	/** When its agent started. Without it, it still waits. */
	since?: number;
	triedAgain?: boolean;
	/** The name of the log of its agent. */
	log?: string;
};
type IsAlive = (pid: number) => boolean;
/** Starts the refiner of these tickets, and gives its process. */
type Start = (tickets: number[]) => number;

export const aliveRefiners = ({ refiners }: Queue, isAlive: IsAlive) => refiners.filter(({ pid }) => isAlive(pid));

/** Who works out this ticket now. */
export const refinerOf = (queue: Queue, number: number, isAlive: IsAlive) =>
	aliveRefiners(queue, isAlive).find(({ step, tickets }) => step === "refine" && tickets.includes(number));

/** It is written down before anyone else can look, so that nothing is worked out twice. */
export function addRefiner(queue: Queue, tickets: number[], isAlive: IsAlive, start: Start): void {
	queue.refiners = [...aliveRefiners(queue, isAlive), { pid: start(tickets), tickets, step: "refine" }];
}

export function giveRound(queue: Queue, numbers: number[], isAlive: IsAlive, start: Start): void {
	queue.given = [...new Set([...queue.given, ...numbers])];
	addRefiner(queue, numbers, isAlive, start);
}

type InNext = Pick<Ticket, "number"> & { body: string };

/** What is new in Next goes to one refiner, with what another one left there when one names the other. What a round had already does not start one again by itself. */
export function startRound(queue: Queue, inNext: InNext[], isAlive: IsAlive, start: Start): void {
	queue.given = queue.given.filter((number) => inNext.some((ticket) => ticket.number === number));
	const added = inNext.filter(({ number }) => !queue.given.includes(number));
	if (!added.length) return;
	const goesAlong = (ticket: InNext) => !refinerOf(queue, ticket.number, isAlive) && added.some((other) => names(ticket.body, other.number) || names(other.body, ticket.number));
	const round = inNext.filter((ticket) => added.includes(ticket) || goesAlong(ticket));
	giveRound(queue, round.map(({ number }) => number), isAlive, start);
}

/** The refiner of a comment can have one of its tickets already. */
export function hasTurn(queue: Queue, pid: number, isAlive: IsAlive): boolean {
	const own = queue.refiners.find((refiner) => refiner.pid === pid)!;
	return own.tickets.every((number) => refinerOf(queue, number, isAlive) === own);
}

export function changeRefiner(queue: Queue, pid: number, news: Partial<Refiner>): void {
	Object.assign(queue.refiners.find((refiner) => refiner.pid === pid)!, news);
}

/** What a refiner works on besides what it was given, such as a ticket that it made. */
export function addToRefiner(queue: Queue, pid: number, number: number): void {
	const { tickets } = queue.refiners.find((refiner) => refiner.pid === pid)!;
	if (!tickets.includes(number)) tickets.push(number);
}

export function endRefiner(queue: Queue, pid: number): void {
	queue.refiners = queue.refiners.filter((refiner) => refiner.pid !== pid);
}

/** A ticket that goes back to Next is new there, also when no window saw it leave. */
export function addAgain(queue: Queue, number: number): void {
	queue.given = queue.given.filter((other) => other !== number);
}
