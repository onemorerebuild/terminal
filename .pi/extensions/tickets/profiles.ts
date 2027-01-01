// What an agent gets: the profile of its step, from .pi/team.
import * as fs from "node:fs";
import * as path from "node:path";
import { LINE_KINDS } from "./progress.ts";
import { stepProfile } from "./templates.ts";

export type Step = "build" | "review" | "refine" | "check" | "plan";
/** A step without a model in its profile gets the one of the difficulty of its ticket. */
export type Profile = { name: string; model?: string; tools: string[]; skills: string[]; startsWith: (typeof LINE_KINDS)[number][]; text: string };

/** The ticket tools come with the role of the agent, so a profile can name one that this agent does not have. */
const TICKET_TOOLS = ["ticket_update", "ticket_result", "ticket_question", "ticket_found"];

/** pi puts the text of the skill in front, so a builder has it for every ticket. */
export const BUILD_PROMPT = "/skill:think-out-the-work Build TICKET.md.";

const inTeam = (root: string, ...parts: string[]) => path.join(root, ".pi/team", ...parts);

function readFile(root: string, name: string): string {
	const file = inTeam(root, "profiles", `${name}.md`);
	if (!fs.existsSync(file)) throw new Error(`There is no profile file ${name}.md.`);
	return fs.readFileSync(file, "utf8").trim();
}

const listOf = (text: string) => text.split(",").map((one) => one.trim()).filter(Boolean);

export function readProfile(root: string, step: Step): Profile {
	const chosen = stepProfile(root, step);
	if (!chosen) throw new Error(`The settings have no profile for the step ${step}.`);
	return readNamedProfile(root, chosen);
}

/** Also for a profile that no step has. */
export function readNamedProfile(root: string, chosen: string): Profile {
	const [, top = "", own = ""] = readFile(root, chosen).match(/^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/) ?? [];
	const fields = new Map(top.split("\n").map((line) => [line.split(":")[0], line.slice(line.indexOf(":") + 1).trim()]));
	const missing = (part: string) => new Error(`The profile ${chosen} has no ${part}.`);
	for (const part of ["name", "tools"]) if (!fields.get(part)) throw missing(part);
	// An agent without skills, or without lines of the log, has the line with nothing on it.
	for (const part of ["skills", "starts_with"]) if (!fields.has(part)) throw missing(part);
	if (!own.trim()) throw missing("text");

	const skills = listOf(fields.get("skills")!);
	const unknown = skills.find((skill) => !fs.existsSync(inTeam(root, "skills", skill, "SKILL.md")));
	if (unknown) throw new Error(`The profile ${chosen} has the skill ${unknown}, there is no such skill.`);
	const startsWith = listOf(fields.get("starts_with")!);
	const noKind = startsWith.find((kind) => !LINE_KINDS.some((known) => known === kind));
	if (noKind) throw new Error(`The profile ${chosen} starts with the kind ${noKind}, there is no such kind.`);
	const text = `${readFile(root, "everyone")}\n\n${own.trim()}`;
	const model = fields.get("model");
	return { name: fields.get("name")!, ...(model && { model }), tools: listOf(fields.get("tools")!), skills, startsWith: startsWith as Profile["startsWith"], text };
}

/** How pi is started, so that the agent has what its profile says and nothing else. */
export function agentArgs(root: string, { model, tools, skills, text }: Profile & { model: string }): string[] {
	return [
		...["--model", model, "--tools", tools.join(",")],
		// pi keeps the MCP tools when the list names none.
		...(tools.some((tool) => tool.startsWith("mcp__")) ? [] : ["--no-mcp"]),
		"--no-skills",
		...skills.flatMap((skill) => ["--skill", inTeam(root, "skills", skill)]),
		...["--append-system-prompt", text],
	];
}

/** Named in the prompt, a skill is surely read. pi does not list every skill to the agent. */
export const withSkills = ({ skills }: Pick<Profile, "skills">, task: string) => [...skills.map((skill) => `/skill:${skill}`), task].join(" ");

const TOOL_PROBLEM = "The profile has a tool that does not exist:";

export function wrongTools(wanted: string[], existing: string[]): string | undefined {
	const unknown = wanted.filter((tool) => !(tool.startsWith("mcp__") && tool.endsWith("*")) && !TICKET_TOOLS.includes(tool) && !existing.includes(tool));
	if (unknown.length) return `${TOOL_PROBLEM} ${unknown.join(", ")}.`;
}

/** Only the agent knows which tools exist, so the chain finds the problem in its log. */
export const toolProblemIn = (log: string): string | undefined => log.split("\n").find((line) => line.startsWith(TOOL_PROBLEM));
