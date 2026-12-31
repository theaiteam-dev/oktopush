// The two commands that can review a branch, and what asking them has in
// common: one question, one answer in the form of a JSON schema.
import { askClaude } from "./claude";
import { askCodex } from "./codex";
import { CannotRun, NAME } from "./types";

export interface Tokens {
  /** Input that was neither written to a cache nor read from one. */
  input: number;
  cache_write: number;
  cache_read: number;
  output: number;
}

/** What one of the two commands gave back. */
export interface Reply {
  answer: unknown;
  /** The model that answered, when the command says so. */
  model?: string;
  tokens: Tokens | null;
  /** The end of what the command said, for the case that `answer` cannot be read. */
  said: string;
}

export interface Model {
  model: string;
  effort: string;
}

export interface Harness extends Model {
  name: HarnessName;
  /** Whether it can run `git diff` itself. */
  shell: boolean;
  ask: (question: Question) => Reply;
}

export interface Question extends Model {
  prompt: string;
  schema: object;
}

/** Who answered, for the output and the log. */
export interface Answered extends Model {
  harness: string;
  tokens: Tokens | null;
}

/** The model and effort here are the defaults, for the first check and for judging the answers. README.md has the numbers behind them. */
export const HARNESSES = {
  codex: { shell: true, ask: askCodex, model: "gpt-6.2-sol", effort: "low" },
  claude: { shell: false, ask: askClaude, model: "claude-sonnet-5-6", effort: "medium" },
};

export type HarnessName = keyof typeof HARNESSES;

/** Text and numbers only, every field required: what the structured output of both accepts. */
export const text = { type: "string" };
export const list = (items: unknown) => ({ type: "array", items });
export const object = (properties: Record<string, unknown>) => ({
  type: "object", additionalProperties: false, required: Object.keys(properties), properties,
});

/** Whether an answer has the form that was asked for. */
function fits(value: any, schema: any): boolean {
  if (schema.type === "array") return Array.isArray(value) && value.every((x) => fits(x, schema.items));
  if (schema.type === "object") return typeof value === "object" && value !== null && schema.required.every((k: string) => fits(value[k], schema.properties[k]));
  if (schema.type === "integer") return Number.isInteger(value);
  return typeof value === "string" && (!schema.enum || schema.enum.includes(value));
}

/** An answer in the form of `properties`. Anything else is "could not run". Nothing switches to the other harness by itself. */
export function ask({ name, model, effort, ask }: Harness, prompt: string, properties: Record<string, unknown>): { answer: any; by: Answered } {
  const schema = object(properties);
  try {
    const { answer, model: answered, tokens, said } = ask({ prompt, schema, model, effort });
    if (!fits(answer, schema)) throw new CannotRun(`${name} gave no readable answer: ${said || "it said nothing"}`);
    return { answer, by: { harness: name, model: answered ?? model, effort, tokens } };
  } catch (e) {
    if (!(e instanceof CannotRun)) throw e;
    const other = Object.keys(HARNESSES).filter((r) => r !== name).join(" or ");
    throw new CannotRun(`${e.message}\nThe other harness is a choice: ${NAME} --harness ${other}`);
  }
}
