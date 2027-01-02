// Reads a flow from YAML. `node engine/flow.ts <file>` says whether it is right.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { difficultyNames } from "../.pi/extensions/tickets/templates.ts";
import { DONE, type Flow, profileFile, scriptFile, USER, WAIT } from "./agreement.ts";

const ROOT = path.dirname(import.meta.dirname);
// `yq` keeps both of a repeated name, and in JSON the last one would silently win
const NAMES_TWICE = `[.. | select(tag == "!!map") | keys | group_by(.) | .[] | select(length > 1) | .[0]]`;

type Mapping = Record<string, unknown>;
type Kind = { fits: (value: unknown) => boolean; wanted: string };
type Fields = Record<string, Kind>;

const isMapping = (value: unknown): value is Mapping => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isTextMapping = (value: unknown) => isMapping(value) && Object.values(value).every(isText);

const TEXT: Kind = { fits: isText, wanted: "a text" };
const SECONDS: Kind = { fits: (value) => typeof value === "number" && value > 0, wanted: "a number above 0" };
const STEPS: Kind = { fits: (value) => isMapping(value) && Object.keys(value).length > 0, wanted: "one step or more, each with its name" };
const NEXT: Kind = { fits: isTextMapping, wanted: "a list of outcomes, each with where it goes" };
const TIMES: Kind = { fits: (value) => Number.isInteger(value) && (value as number) >= 1, wanted: "a whole number of 1 or more" };
const SKILLS: Kind = { fits: (value) => Array.isArray(value) && value.every(isText), wanted: "a list of names" };
const MODELS: Kind = { fits: isTextMapping, wanted: "a model for each difficulty" };

const FLOW_FIELDS: Fields = { name: TEXT, column: TEXT, look_every_seconds: SECONDS, steps: STEPS };

export type ReadFlow = { flow: Flow } | { mistakes: string[] };

/** `root` is the repository in which the scripts, profiles and skills of the flow are looked up. */
export function readFlow(text: string, root = ROOT): ReadFlow {
	let value: unknown;
	let twice: string[];
	try {
		value = yq(".", text);
		twice = yq(NAMES_TWICE, text) as string[];
	} catch (error) {
		const { status, stderr, message } = error as Error & { status?: number; stderr?: string };
		// Without a status `yq` did not run, which says nothing about the text
		if (typeof status !== "number" && !(error instanceof SyntaxError)) throw error;
		return { mistakes: [`the flow: not YAML. ${(stderr || message).trim()}`] };
	}
	if (twice.length) return { mistakes: twice.map((name) => `the flow: not YAML. ${name} is there twice`) };
	const mistakes = flowMistakes(value, root);
	return mistakes.length ? { mistakes } : { flow: value as Flow };
}

// More than one document is more than one JSON value, which `JSON.parse` refuses
const yq = (expression: string, text: string): unknown => JSON.parse(execFileSync("yq", ["-o=json", expression], { input: text, encoding: "utf8", stdio: "pipe" }));

function flowMistakes(flow: unknown, root: string): string[] {
	if (!isMapping(flow)) return ["the flow: must have name, column, look_every_seconds and steps"];
	const mistakes = fieldMistakes("the flow", flow, FLOW_FIELDS);
	if (!STEPS.fits(flow.steps)) return mistakes;
	const steps = flow.steps as Mapping;
	for (const [name, step] of Object.entries(steps)) mistakes.push(...stepMistakes(name, step, steps, root));
	return [...mistakes, ...wayMistakes(steps)];
}

function fieldMistakes(where: string, value: Mapping, required: Fields, optional: Fields = {}): string[] {
	const known = { ...required, ...optional };
	const unknown = Object.keys(value).filter((field) => !Object.hasOwn(known, field)).map((field) => `${where}: unknown field ${field}`);
	const missing = Object.keys(required).filter((field) => !Object.hasOwn(value, field)).map((field) => `${where}: missing field ${field}`);
	const wrong = Object.entries(known)
		.filter(([field, kind]) => Object.hasOwn(value, field) && !kind.fits(value[field]))
		.map(([field, kind]) => `${where}: ${field} must be ${kind.wanted}`);
	return [...unknown, ...missing, ...wrong];
}

function stepMistakes(name: string, step: unknown, steps: Mapping, root: string): string[] {
	const where = `step ${name}`;
	if (!isMapping(step)) return [`${where}: must have next, and script or agent`];
	return [...stepFieldMistakes(where, step), ...outcomeMistakes(where, step, steps), ...modelMistakes(where, step), ...partMistakes(where, step, root)];
}

function stepFieldMistakes(where: string, step: Mapping): string[] {
	const script = Object.hasOwn(step, "script");
	const agent = Object.hasOwn(step, "agent");
	// A step with a misspelled `agent` is still meant for one
	const forAgent = agent || (!script && (Object.hasOwn(step, "skills") || Object.hasOwn(step, "model")));
	const work: Fields = forAgent ? { agent: TEXT, skills: SKILLS, model: MODELS } : script ? { script: TEXT } : {};
	const mistakes = fieldMistakes(where, step, { next: NEXT, ...work }, { at_most: TIMES, ...(agent && script ? { script: TEXT } : {}) });
	if (!script && !forAgent) mistakes.push(`${where}: missing field script or agent`);
	if (script && agent) mistakes.push(`${where}: has both script and agent`);
	return mistakes;
}

function outcomeMistakes(where: string, step: Mapping, steps: Mapping): string[] {
	if (!isMapping(step.next)) return [];
	return Object.entries(step.next).flatMap(([outcome, to]) => {
		if (outcome === WAIT) return [`${where}: next can not have ${WAIT}, a script can always give it`];
		if (!isText(to) || to === USER || to === DONE || Object.hasOwn(steps, to)) return [];
		return [`${where}: ${outcome} goes to ${to}, which is no step`];
	});
}

function modelMistakes(where: string, step: Mapping): string[] {
	const { model } = step;
	if (!isMapping(model)) return [];
	const difficulties = difficultyNames(ROOT);
	const unknown = Object.keys(model).filter((name) => !difficulties.includes(name)).map((name) => `${where}: unknown field model.${name}`);
	const missing = difficulties.filter((name) => !Object.hasOwn(model, name)).map((name) => `${where}: no model for ${name}`);
	return [...unknown, ...missing];
}

function partMistakes(where: string, step: Mapping, root: string): string[] {
	const parts: string[] = [];
	if (isText(step.script)) parts.push(scriptFile(step.script));
	if (isText(step.agent)) parts.push(profileFile(step.agent));
	if (Array.isArray(step.skills)) parts.push(...step.skills.filter(isText).map((skill) => path.join(ROOT, ".pi/team/skills", skill)));
	return parts
		.map((part) => path.relative(ROOT, part))
		.filter((part) => !fs.existsSync(path.join(root, part)))
		.map((part) => `${where}: there is no ${part}`);
}

/** What is wrong with how the steps lead to each other. */
function wayMistakes(steps: Mapping): string[] {
	const names = Object.keys(steps);
	const ways = new Map(names.map((name) => [name, targets(steps[name], steps)]));
	const reached = reachable([names[0]], ways);
	const lost = names.filter((name) => !reached.has(name)).map((name) => `step ${name}: never reached`);
	return [...lost, ...endlessMistakes(steps, ways)];
}

function targets(step: unknown, steps: Mapping): string[] {
	if (!isMapping(step) || !isMapping(step.next)) return [];
	return Object.values(step.next).filter((to): to is string => isText(to) && Object.hasOwn(steps, to));
}

function reachable(from: string[], ways: Map<string, string[]>): Set<string> {
	const found = new Set(from.filter((name) => ways.has(name)));
	// A Set also visits what is added while it is walked
	for (const name of found) for (const to of ways.get(name)!) if (ways.has(to)) found.add(to);
	return found;
}

/** Every way back needs a step with `at_most`: without those steps no way may lead back. */
function endlessMistakes(steps: Mapping, ways: Map<string, string[]>): string[] {
	const unlimited = new Map([...ways].filter(([name]) => !Object.hasOwn((steps[name] ?? {}) as Mapping, "at_most")));
	const after = new Map([...unlimited].map(([name, next]) => [name, reachable(next, unlimited)]));
	const rounds = [...after]
		.filter(([name, later]) => later.has(name))
		.map(([name, later]) => [...after.keys()].filter((other) => later.has(other) && after.get(other)!.has(name)).join(", "));
	return [...new Set(rounds)].map((round) => `${round.includes(", ") ? "steps" : "step"} ${round}: a way back without at_most, which could go round forever`);
}

if (import.meta.main) {
	const file = process.argv[2];
	if (!file) {
		console.error("Use: node engine/flow.ts <file>");
		process.exit(1);
	}
	const read = readFlow(fs.readFileSync(file, "utf8"));
	if ("mistakes" in read) {
		console.error(read.mistakes.join("\n"));
		process.exitCode = 1;
	} else console.log(`${file} is right.`);
}
