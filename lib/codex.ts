// The question to codex: `codex exec` on the ChatGPT login of this machine, read-only.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Question, Reply } from "./harness";
import { CannotRun, parse, short, TIME_LIMIT_MS } from "./types";

function needSubscription(env: NodeJS.ProcessEnv): void {
  const r = spawnSync("codex", ["login", "status"], { env, encoding: "utf8", timeout: 60_000 });
  if (r.error) throw new CannotRun(`codex: ${r.error.message}`);
  if (r.status !== 0) throw new CannotRun("codex is not logged in. Run: codex login");
  if (/API key/i.test(r.stdout + r.stderr)) throw new CannotRun("codex is logged in with an API key and not with a subscription, so the check would be billed to an API account");
}

/**
 * The reviewer reads the code with commands in codex's own sandbox. Where that
 * does not start, codex still answers, from the diff alone.
 */
function needSandbox(env: NodeJS.ProcessEnv): void {
  const r = spawnSync("codex", ["sandbox", "--", "git", "rev-parse", "HEAD"], { env, encoding: "utf8", timeout: 60_000 });
  if (r.error) throw new CannotRun(`codex: ${r.error.message}`);
  if (r.status !== 0) {
    throw new CannotRun(`codex could not open the files, because its sandbox does not start on this machine (${r.stderr.trim().slice(-200)}). See README.md`);
  }
}

export function askCodex({ prompt, schema, model, effort }: Question): Reply {
  const dir = mkdtempSync(join(tmpdir(), "oktopush-"));
  try {
    const schemaFile = join(dir, "schema.json");
    const answerFile = join(dir, "answer.json");
    writeFileSync(schemaFile, JSON.stringify(schema));
    // The subscription login is meant. A key in the environment would bill an API account.
    const { OPENAI_API_KEY: _a, CODEX_API_KEY: _b, ...env } = process.env;
    needSubscription(env);
    needSandbox(env);
    const r = spawnSync("codex", [
      "exec", "-m", model, "-c", `model_reasoning_effort=${JSON.stringify(effort)}`, "-c", 'web_search="disabled"',
      // Otherwise codex takes the AGENTS.md of the branch as its instructions, and a branch could tell its reviewer to find nothing.
      "-c", "project_doc_max_bytes=0",
      "-s", "read-only", "--ignore-user-config", "--ephemeral", "--json",
      "--output-schema", schemaFile, "-o", answerFile, "-",
    ], { env, input: prompt, encoding: "utf8", timeout: TIME_LIMIT_MS, maxBuffer: 256 * 1024 * 1024 });
    if (r.error) throw new CannotRun(`codex: ${r.error.message}`);
    const events = r.stdout.split("\n").map(parse).filter(Boolean);
    const said = short(events.filter((e) => /error|failed/.test(e.type)).map((e) => e.message ?? e.error?.message).filter(Boolean).join(" ") || r.stderr);
    if (r.status !== 0) throw new CannotRun(`codex ended with ${r.status ?? r.signal}: ${said}`);
    let answer: unknown;
    try {
      answer = parse(readFileSync(answerFile, "utf8"));
    } catch {
      // No file: the same as a file nobody can read.
    }
    const used = events.findLast((e) => e.type === "turn.completed")?.usage;
    const written = used?.cache_write_input_tokens ?? 0;
    const read = used?.cached_input_tokens ?? 0;
    return {
      answer, said,
      tokens: used ? { input: used.input_tokens - written - read, cache_write: written, cache_read: read, output: used.output_tokens } : null,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
