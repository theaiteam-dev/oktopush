import { renameSync, writeFileSync } from "node:fs";
import { bin } from "../package.json";

/** What the command is called. package.json is the one place that says it. */
export const NAME = Object.keys(bin)[0]!;

/** The check did not happen. Always exit 2, never a pass. */
export class CannotRun extends Error {}

/** For one question to a reviewer. */
export const TIME_LIMIT_MS = 10 * 60 * 1000;

export function parse(json: string): any {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/** In one step, so that a run that is stopped here leaves the old file and not half of the new one. */
export function replaceFile(file: string, content: unknown): void {
  const next = `${file}.${process.pid}`;
  writeFileSync(next, `${JSON.stringify(content, null, 1)}\n`);
  renameSync(next, file);
}

/** The end of what a command said, on one line. */
export const short = (said: string) => said.replace(/\s+/g, " ").trim().slice(-300);

export interface Finding {
  path: string;
  line: number;
  severity: "critical" | "warning" | "suggestion";
  message: string;
  fix: string;
  test: string;
}

/** `left`: a real problem the author answered with a reason that stands. A person decides about it. */
export type Status = "open" | "resolved" | "dropped" | "left";

/** A critical finding or a warning. It fails the check while it is open. */
export interface Failure extends Finding {
  id: string;
  /** The run that reported it. */
  run: number;
  status: Status;
  /** The reviewer's last word on it. */
  why?: string;
  /** The author's reason in the reviewer's words, for the person who decides. */
  authorReason?: string;
  /** The run that ended it. */
  closed?: number;
  /** The author's answer that no run has judged yet. */
  answer?: string;
  /** How many answers were judged. The second one ends the failure. */
  judged: number;
}

export interface State {
  /** The merge base of the last run. */
  base: string;
  runs: number;
  /** The working tree of the last run. */
  tree: string;
  failures: Failure[];
}
