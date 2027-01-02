// Plays `pi` in a test: it does what PLAY says with the real extension, and writes its session as `pi` does.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { registerHooks } from "node:module";

/** One answer of the model. Each costs 0.5 and takes 2 seconds. */
export type Act = { tool: "bash"; input: { command: string } } | { tool: "step_done"; input: { outcome: string; text: string } } | "hangs" | "fails" | "stops";

type Tool = { name: string; execute: (id: string, input: object) => Promise<{ details: object }> };
type OnCall = (call: { toolName: string; input: object }) => Promise<{ reason: string } | undefined>;

const TYPEBOX = "data:text/javascript,const any = new Proxy(() => any, { get: () => any }); export { any as Type };";
registerHooks({ resolve: (name, from, next) => (name === "typebox" ? { url: TYPEBOX, shortCircuit: true } : next(name, from)) });

const given = (flag: string) => process.argv[process.argv.indexOf(flag) + 1];
const tools: Tool[] = [];
const onCall: OnCall[] = [];
const { default: extension } = await import(given("-e"));
extension({ registerTool: (tool: Tool) => tools.push(tool), on: (_event: string, handler: OnCall) => onCall.push(handler) });

const write = (entry: object) => fs.appendFileSync(given("--session"), `${JSON.stringify(entry)}\n`);
const USAGE = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cost: { total: 0.5 } };
const say = (stopReason: string) => write({ type: "message", message: { role: "assistant", content: [], usage: USAGE, durationMs: 2000, stopReason } });

async function call(toolName: string, input: object): Promise<object> {
	if (!given("--tools").split(",").includes(toolName)) throw new Error(`There is no tool ${toolName}.`);
	for (const handler of onCall) {
		const stopped = await handler({ toolName, input });
		if (stopped) throw new Error(stopped.reason);
	}
	if (toolName !== "bash") return tools.find(({ name }) => name === toolName)!.execute("1", input);
	const { status, stderr } = spawnSync("sh", ["-c", (input as { command: string }).command], { encoding: "utf8" });
	if (status !== 0) throw new Error(stderr);
	return {};
}

if (!fs.existsSync(given("--session"))) write({ type: "session", version: 3 });
write({ type: "message", message: { role: "user", content: process.argv.at(-1) } });
for (const act of JSON.parse(process.env.PLAY!) as Act[]) {
	if (act === "hangs") await new Promise(() => setInterval(() => {}, 1000));
	if (act === "fails") {
		say("error");
		process.exit(1);
	}
	if (act === "stops") {
		say("stop");
		continue;
	}
	const { tool, input } = act as Exclude<Act, string>;
	say("toolUse");
	const result = await call(tool, input).then(
		(done) => ({ ...done, isError: false }),
		(error) => ({ content: [{ type: "text", text: error.message }], isError: true }),
	);
	write({ type: "message", message: { role: "toolResult", toolName: tool, ...result } });
}
