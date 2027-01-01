// Moving a ticket on the board, also when GitHub refuses it.
import type { Status } from "./rules.ts";

/** A move that still has to happen. It counts while the board has one of the columns in `from`, after that the user moved the ticket. */
export type Refused = { to: Status; from?: readonly string[] };

export type Board = {
	columnOf(number: number): Promise<string>;
	put(number: number, column: Status): Promise<void>;
	refusedOf(number: number): Refused | undefined;
	save(number: number, refused: Refused | undefined): void;
};

const counts = (onBoard: string, { from }: Refused) => !from || from.includes(onBoard);

/** Where a ticket is for the work, also when the board is behind. */
export const columnNow = (onBoard: string, refused: Refused | undefined) => (refused && counts(onBoard, refused) ? refused.to : onBoard);

/** An agent has the first, what it runs from bash has the second. */
const OF_AN_AGENT = ["TICKET_ROLE", "PI_SESSION_ID"];

export function wrongMove(to: Status, env: NodeJS.ProcessEnv): string | undefined {
	if (to === "Approved" && OF_AN_AGENT.some((name) => env[name])) return "Only the user approves: an agent and its scripts can not move a ticket to Approved.";
}

/** A refused move does not throw, `moveAgain` tells what is wrong. */
export async function moveOrLater(board: Board, number: number, to: Status): Promise<void> {
	const before = board.refusedOf(number);
	let onBoard: string | undefined;
	try {
		onBoard = await board.columnOf(number);
		if (onBoard !== to) await board.put(number, to);
	} catch {
		return board.save(number, { to, from: onBoard === undefined ? before?.from : [onBoard] });
	}
	if (before) board.save(number, undefined);
}

export async function moveAgain(board: Board, number: number): Promise<void> {
	const refused = board.refusedOf(number);
	if (!refused) return;
	if (counts(await board.columnOf(number), refused)) await board.put(number, refused.to);
	board.save(number, undefined);
}
