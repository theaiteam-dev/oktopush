// What a check runs with: the harness, and its model and effort. An option
// counts first, then the environment, then what `use` saved for the user of
// this machine, then the default. A file in the repository has no say in it:
// a branch could choose its own reviewer.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { HARNESSES, type HarnessName, type Model } from "./harness";
import { CannotRun, NAME, parse, replaceFile } from "./types";

export const SETTINGS = ["model", "effort"] as const;

type Settings = Partial<Record<(typeof SETTINGS)[number], string>>;

/** Model and effort belong to one harness, so that a model of Claude never ends up with codex. */
type Saved = { harness?: HarnessName } & Partial<Record<HarnessName, Settings>>;

export type Options = Settings & { harness?: string };

interface Value {
  value: string;
  from: string;
}

export type Choice = { harness: Value & { value: HarnessName } } & Record<(typeof SETTINGS)[number], Value>;

const inEnvironment = (setting: string) => `${NAME}_${setting}`.toUpperCase();

function known(name: string, from: string): HarnessName {
  if (Object.hasOwn(HARNESSES, name)) return name as HarnessName;
  throw new CannotRun(`${from}: there is no harness "${name}", only ${Object.keys(HARNESSES).join(" and ")}`);
}

export function savedFile(): string {
  const { XDG_CONFIG_HOME: folder } = process.env;
  return join(folder && isAbsolute(folder) ? folder : join(homedir(), ".config"), NAME, "config.json");
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** What is not understood stops the check. Otherwise another model than the chosen one would review, without a word. */
function readSaved(): Saved {
  const file = savedFile();
  let content: string;
  try {
    content = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new CannotRun(`the saved choice in ${file} cannot be read: ${(e as Error).message}`);
  }
  const saved = parse(content);
  const wrong = (what: string) => new CannotRun(`the saved choice in ${file} cannot be read: ${what}. Correct it, or remove it with: ${NAME} use --reset`);
  if (!isObject(saved)) throw wrong("it is not a JSON object");
  const { harness, ...each } = saved;
  if (harness !== undefined) known(String(harness), file);
  for (const [name, settings] of Object.entries(each)) {
    known(name, file);
    if (!isObject(settings)) throw wrong(`"${name}" is not an object`);
    for (const [setting, value] of Object.entries(settings)) {
      if (!(SETTINGS as readonly string[]).includes(setting)) throw wrong(`there is no setting "${setting}"`);
      if (typeof value !== "string" || !value) throw wrong(`the ${setting} of ${name} is not a name`);
    }
  }
  return saved as Saved;
}

/** Claude, or codex when only codex is installed. A login is not looked at: the one that is not logged in says so. */
function usualHarness(): Value {
  if (!Bun.which("claude") && Bun.which("codex")) return { value: "codex", from: "default, claude is not installed" };
  return { value: "claude", from: "default" };
}

export function choose(options: Options): Choice {
  const saved = readSaved();
  const environment = (setting: string) => process.env[inEnvironment(setting)] || undefined;
  const pick = (option: keyof Options, inEffect: string | undefined, kept: string | undefined, usual: Value): Value => {
    if (options[option] !== undefined) return { value: options[option], from: `--${option}` };
    if (inEffect !== undefined) return { value: inEffect, from: inEnvironment(option) };
    return kept !== undefined ? { value: kept, from: "saved" } : usual;
  };
  const picked = pick("harness", environment("harness"), saved.harness, usualHarness());
  const harness = known(picked.value, picked.from);
  // A model in the environment next to a harness is meant for that harness, and not for another one that an option asks for.
  const meant = [undefined, harness].includes(environment("harness") as HarnessName | undefined);
  const setting = (s: (typeof SETTINGS)[number]) => pick(s, meant ? environment(s) : undefined, saved[harness]?.[s], { value: HARNESSES[harness][s], from: "default" });
  return { harness: { value: harness, from: picked.from }, model: setting("model"), effort: setting("effort") };
}

/** Saves the harness, and those of its settings that are given. What was saved for the other harness stays. */
export function save(name: string, given: Settings): void {
  const harness = known(name, "use");
  const saved = readSaved();
  const chosen = Object.fromEntries(SETTINGS.filter((s) => given[s] !== undefined).map((s) => [s, given[s]]));
  const file = savedFile();
  mkdirSync(dirname(file), { recursive: true });
  replaceFile(file, { ...saved, harness, [harness]: { ...saved[harness], ...chosen } });
}

export function reset(): void {
  rmSync(savedFile(), { force: true });
}
