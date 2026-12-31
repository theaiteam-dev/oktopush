// The question to Claude: `claude -p` on the subscription login of this
// machine. It can read and search files in the repository, and nothing else.
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { realpathSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";
import type { Question, Reply } from "./harness";
import { CannotRun, parse, short, TIME_LIMIT_MS } from "./types";

/** The login, and where it is kept. */
const KEPT = ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"];

/**
 * Without the variables of Claude and Anthropic. An API key there would be
 * used before the login and bill an API account. And when an agent in Claude
 * Code calls oktopush, they describe that session: the reviewer would take over
 * its plugins, and was seen to be refused every file.
 */
function environment(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => KEPT.includes(name) || !/^(CLAUDE|ANTHROPIC)/.test(name));
  // A check takes minutes. The cache for an hour, the default with a subscription, costs more to write.
  return { ...Object.fromEntries(kept), FORCE_PROMPT_CACHING_5M: "1" };
}

function run(args: string[], input: string, timeout: number): SpawnSyncReturns<string> {
  const r = spawnSync("claude", args, { env: environment(), input, encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new CannotRun(`claude: ${r.error.message}`);
  return r;
}

function needSubscription(): void {
  const r = run(["auth", "status"], "", 60_000);
  const login = parse(r.stdout);
  if (!login?.loggedIn) throw new CannotRun(`claude is not logged in. Run: claude auth login${login ? "" : ` (${short(r.stderr || r.stdout)})`}`);
  if (login.authMethod !== "claude.ai" && login.authMethod !== "oauth_token") {
    throw new CannotRun(`claude is logged in with "${login.authMethod}" and not with a subscription, so the check would be billed to an API account`);
  }
}

/** Files of this repository that it wanted to read and was not allowed to. What lies outside, also behind a link, is refused on purpose. */
function refused(denials: any[]): string[] {
  const root = realpathSync(process.cwd());
  // Of an absolute pattern, the folder above the first wildcard.
  const folder = (pattern = "") => (isAbsolute(pattern) ? pattern.replace(/[^/]*[*?[{].*$/, "") : ".");
  return denials.map(({ tool_input: at }) => at?.file_path ?? at?.path ?? folder(at?.pattern)).filter((path) => {
    try {
      const real = realpathSync(resolve(path));
      return real === root || real.startsWith(root + sep);
    } catch (e) {
      // A folder that is closed to this user, EPERM on macOS. What does not exist was a guess of the model.
      return ["EACCES", "EPERM"].includes((e as NodeJS.ErrnoException).code ?? "") && resolve(path).startsWith(root + sep);
    }
  });
}

export function askClaude({ prompt, schema, model, effort }: Question): Reply {
  needSubscription();
  const r = run([
    "-p", "--model", model, "--effort", effort, "--output-format", "json", "--json-schema", JSON.stringify(schema),
    // --restricted keeps the three tools inside the repository. No settings, plugins or servers of the user, and no saved session.
    "--tools", "Read,Grep,Glob", "--restricted", "--permission-mode", "dontAsk", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
    "--system-prompt", "You are a careful code reviewer working in a checkout of the branch. You can read and search files.",
  ], prompt, TIME_LIMIT_MS);
  const result = parse(r.stdout);
  const said = short(String(result?.result ?? (r.stderr || r.stdout)));
  if (r.status !== 0 || !result || result.is_error) throw new CannotRun(`claude ended with ${r.status ?? r.signal}: ${said}`);
  const closed = refused(result.permission_denials ?? []);
  if (closed.length > 0) throw new CannotRun(`claude could not open files of this repository: ${closed.slice(0, 3).join(", ")}`);
  // A short side call to a small model can be in the list. The review is the entry that wrote the most.
  const [main] = Object.entries<any>(result.modelUsage ?? {}).sort(([, a], [, b]) => b.outputTokens - a.outputTokens);
  const used = result.usage;
  return {
    answer: result.structured_output, said, model: main?.[0],
    tokens: used ? {
      input: used.input_tokens, cache_write: used.cache_creation_input_tokens ?? 0,
      cache_read: used.cache_read_input_tokens ?? 0, output: used.output_tokens,
    } : null,
  };
}
