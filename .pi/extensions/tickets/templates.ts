import * as fs from "node:fs";
import * as path from "node:path";
import type { KeeperLimits } from "./queue.ts";
import type { TimedStep } from "./standstill.ts";
import { readTemplate, type Template } from "./rules.ts";

const read = (name: string) => readTemplate(fs.readFileSync(path.join(import.meta.dirname, "templates", `${name}.md`), "utf8"));

export const ticketTemplate = (type: string): Template => read(type === "Bug" ? "bug" : "ticket");
export const featureTemplate = (): Template => read("feature");
export const pullRequestTemplate = (): Template => read("pull-request");

const settings = (root: string) => JSON.parse(fs.readFileSync(path.join(root, ".pi/team/settings.json"), "utf8"));

type Models = { build: string; review: string };

export const difficultyNames = (root: string): string[] => Object.keys(settings(root).difficulties);

/** A difficulty without a reviewer has `none` for its review. */
export function difficultyModels(root: string, difficulty: string): { build: string; review?: string } {
	const models: Models | undefined = settings(root).difficulties[difficulty];
	if (!models) throw new Error(`The settings have no difficulty ${difficulty}.`);
	return { build: models.build, review: models.review === "none" ? undefined : models.review };
}

/** The difficulties are in the settings from low to high, above the highest there is nothing. */
export function oneHigher(root: string, difficulty: string): string {
	const names = difficultyNames(root);
	return names[Math.min(names.indexOf(difficulty) + 1, names.length - 1)];
}

/** Sorts what the user writes under a ticket. */
export const sortModel = (root: string): string => settings(root).sort_model;

/** Over this use of the whole computer no new agent starts. */
export const tooMuch = (root: string): { cpuPercent: number; memoryPercent: number } => {
	const { too_much_cpu_percent, too_much_memory_percent } = settings(root);
	return { cpuPercent: too_much_cpu_percent, memoryPercent: too_much_memory_percent };
};

export const redBeforeNewBuilder = (root: string): number => settings(root).red_before_new_builder;

export const stepProfile = (root: string, step: string): string | undefined => settings(root).steps?.[step];

/** When a step stands still. */
export const longestMinutes = (root: string): Record<TimedStep, number> => settings(root).longest_minutes;

/** How often the new part of a session goes in the progress log. */
export const logMinutes = (root: string): number => settings(root).log_minutes;

export const logModel = (root: string): string => settings(root).log_model;

/** When a mistake is proposed as a lesson, and a rule as not needed any more. */
export const lessonLimits = (root: string): { after: number; days: number } => {
	const { propose_after, rule_unused_days } = settings(root);
	return { after: propose_after, days: rule_unused_days };
};

/** When a round of the keeper starts by itself. */
export const keeperLimits = (root: string): KeeperLimits => {
	const { nearly_empty, not_looked_at } = settings(root);
	return { nearlyEmpty: nearly_empty, notLookedAt: not_looked_at };
};

/** How long a brief for the user can be, without its link. */
export const briefWords = (root: string): number => settings(root).brief_words;

/** When what waits for the user gets a brief from the script. */
export const briefAfterMinutes = (root: string): number => settings(root).brief_after_minutes;

/** When what waits for the user may come. */
export const queueTimes = (root: string): { quietMinutes: number; interruptAfterMinutes: number } => {
	const { quiet_minutes, interrupt_after_minutes } = settings(root);
	return { quietMinutes: quiet_minutes, interruptAfterMinutes: interrupt_after_minutes };
};
