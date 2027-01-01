// Follows one session for the progress log. It runs next to pi and not in it, so that it also does the last part when pi is killed.
import * as path from "node:path";
import { command, logs, progressLog, root } from "./github.ts";
import { INSTRUCTION, logNewPart, startAfter } from "./session-log.ts";
import { logMinutes, logModel } from "./templates.ts";

const [file, hasUser, lastEntry] = process.argv.slice(2);
const { TICKET, TICKET_PROFILE = "host" } = process.env;
const session = path.basename(file, ".jsonl");
const position = path.join(logs, "logged", session);

const MODEL_ONLY = ["-p", "--no-session", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-context-files", "--no-tools", "--no-mcp", "--no-approve"];
const ask = (input: string) => command("pi", [...MODEL_ONLY, "--model", logModel(root), "--system-prompt", INSTRUCTION], root, input);
const note = (text: string) => console.log(`${new Date().toISOString()} ${session} ${text}`);

const followed = { file, position, profile: TICKET_PROFILE, ticket: Number(TICKET) || undefined, hasUser: hasUser === "true" };
// What went wrong is still new the next time.
const log = () => logNewPart(followed, { progress: progressLog, ask, note }).catch((error) => note(`Failed: ${error.stderr || error.message}`));

startAfter(position, lastEntry);
const clock = setInterval(log, logMinutes(root) * 60_000);
// pi holds the other side, however it ends.
process.stdin.on("end", () => {
	clearInterval(clock);
	log();
});
process.stdin.resume();
