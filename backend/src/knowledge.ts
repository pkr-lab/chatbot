import fs from "node:fs";
import path from "node:path";

interface Entry {
  muster: string;
  nurBeiTreffer?: boolean;
}

interface Settings {
  profil: string;
  allgemein: string;
  ausschliessen?: string[];
  themen?: Record<string, string>;
  befehle?: Record<string, string[]>;
  hinweis?: Record<string, string>;
}

interface KnowledgeFile {
  name: string;
  text: string;
  pattern: RegExp | null;
  onlyOnHit: boolean;
}

export interface Excerpt {
  text: string;
  sources: string[];
}

export interface Knowledge {
  select: (question: string) => Excerpt;
  commands: string[];
  commandsIn: (text: string) => string[];
  withoutCommands: (text: string) => string;
  suggest: (question: string) => string | null;
}

const nothing = (): Excerpt => ({ text: "", sources: [] });
const empty: Knowledge = {
  select: nothing,
  commands: [],
  commandsIn: () => [],
  withoutCommands: (text) => text,
  suggest: () => null,
};
const titleOf = (name: string, text: string): string => /^# (.+)$/m.exec(text)?.[1]?.trim() ?? name;

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;

export const loadKnowledge = (dir: string | undefined, maxChars: number): Knowledge => {
  if (!dir) return empty;
  const settings = readJson<Settings>(path.join(dir, "plaudi.json"));
  const themen = readJson<Record<string, Record<string, string | Entry>>>(path.join(dir, "themen.json"))[settings.profil] ?? {};
  const excluded = new Set(settings.ausschliessen ?? []);
  const general = new RegExp(settings.allgemein, "i");
  const scopes = new Map(Object.entries(settings.befehle ?? {}).map(([name, prefixes]) => [name.toLowerCase(), prefixes]));
  const commands = [...scopes.keys()];
  const commandPattern = commands.length > 0 ? new RegExp(`(?<=^|\\s)/(${commands.join("|")})(?![\\p{L}\\p{N}_/-])`, "giu") : null;

  const files: KnowledgeFile[] = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .flatMap((file) => {
      const name = file.replace("__", "/");
      if (excluded.has(name)) return [];
      const entry = settings.themen?.[name] ?? themen[name];
      const source = typeof entry === "string" ? entry : entry?.muster;
      const text = fs
        .readFileSync(path.join(dir, file), "utf8")
        .split("\n")
        .filter((line) => !line.includes("[PLATZHALTER"))
        .join("\n")
        .trim();
      if (!text || (!source && !name.startsWith("alle/"))) return [];
      const onlyOnHit = typeof entry === "object" && entry.nurBeiTreffer === true;
      return [{ name, text, pattern: source ? new RegExp(source, "gi") : null, onlyOnHit }];
    });

  const commandsIn = (text: string): string[] =>
    commandPattern ? [...text.matchAll(commandPattern)].map((match) => match[1]?.toLowerCase() ?? "") : [];
  const withoutCommands = (text: string): string => (commandPattern ? text.replace(commandPattern, " ") : text);

  const triggers = Object.entries(settings.hinweis ?? {})
    .map(([name, source]) => ({ name: name.toLowerCase(), pattern: new RegExp(source, "gi") }))
    .filter((trigger) => scopes.has(trigger.name));

  const suggest = (question: string): string | null => {
    const ranked = triggers
      .map((trigger) => ({ name: trigger.name, count: question.match(trigger.pattern)?.length ?? 0 }))
      .filter((trigger) => trigger.count > 0)
      .sort((a, b) => b.count - a.count);
    return ranked[0]?.name ?? null;
  };

  const select = (input: string): Excerpt => {
    const used = commandsIn(input);
    if (commandPattern && used.length === 0) return nothing();
    const prefixes = used.flatMap((command) => scopes.get(command) ?? []);
    const question = withoutCommands(input);
    const scope = commandPattern ? files.filter((file) => prefixes.some((prefix) => file.name.startsWith(prefix))) : files;
    const hits = scope
      .flatMap((file) => {
        const count = file.pattern ? (question.match(file.pattern)?.length ?? 0) : 0;
        return count > 0 ? [{ file, count }] : [];
      })
      .sort((a, b) => b.count - a.count)
      .map((hit) => hit.file);
    if (!commandPattern && hits.length === 0 && !general.test(question)) return nothing();
    const order = (name: string): number => prefixes.findIndex((prefix) => name.startsWith(prefix));
    const fallback =
      commandPattern && hits.length === 0
        ? scope.filter((file) => file.pattern && !file.onlyOnHit).sort((a, b) => order(a.name) - order(b.name))
        : [];
    let total = 0;
    const selected: { name: string; text: string }[] = [];
    const sources: string[] = [];
    for (const file of [...scope.filter((candidate) => !candidate.pattern), ...hits, ...fallback]) {
      if (total + file.text.length > maxChars) continue;
      total += file.text.length;
      selected.push({ name: file.name, text: `### ${file.name}\n\n${file.text}` });
      sources.push(titleOf(file.name, file.text));
    }
    const text = selected
      .sort((a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name))
      .map((entry) => entry.text)
      .join("\n\n");
    return { text, sources };
  };

  return { select, commands, commandsIn, withoutCommands, suggest };
};
