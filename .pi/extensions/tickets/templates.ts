import * as fs from "node:fs";
import * as path from "node:path";
import { readTemplate, type Template } from "./rules.ts";

const read = (name: string) => readTemplate(fs.readFileSync(path.join(import.meta.dirname, "templates", `${name}.md`), "utf8"));

export const ticketTemplate = (type: string): Template => read(type === "Bug" ? "bug" : "ticket");
export const featureTemplate = (): Template => read("feature");
export const pullRequestTemplate = (): Template => read("pull-request");

/** The model and how hard it thinks, for the review of a whole feature. */
export const featureReviewModel = (root: string): string => JSON.parse(fs.readFileSync(path.join(root, ".pi/team/settings.json"), "utf8")).feature_review;
