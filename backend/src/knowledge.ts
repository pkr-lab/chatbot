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
}

interface KnowledgeFile {
  name: string;
  text: string;
  pattern: RegExp | null;
}

export interface Excerpt {
  text: string;
  sources: string[];
}

export interface Knowledge {
  select: (question: string) => Excerpt;
}

const nothing = (): Excerpt => ({ text: "", sources: [] });
const empty: Knowledge = { select: nothing };
const titleOf = (name: string, text: string): string => /^# (.+)$/m.exec(text)?.[1]?.trim() ?? name;

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;

export const loadKnowledge = (dir: string | undefined, maxChars: number): Knowledge => {
  if (!dir) return empty;
  const settings = readJson<Settings>(path.join(dir, "plaudi.json"));
  const themen = readJson<Record<string, Record<string, string | Entry>>>(path.join(dir, "themen.json"))[settings.profil] ?? {};
  const excluded = new Set(settings.ausschliessen ?? []);
  const general = new RegExp(settings.allgemein, "i");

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
      return [{ name, text, pattern: source ? new RegExp(source, "gi") : null }];
    });

  const select = (question: string): Excerpt => {
    const hits = files
      .flatMap((file) => {
        const count = file.pattern ? (question.match(file.pattern)?.length ?? 0) : 0;
        return count > 0 ? [{ file, count }] : [];
      })
      .sort((a, b) => b.count - a.count)
      .map((hit) => hit.file);
    if (hits.length === 0 && !general.test(question)) return nothing();
    let total = 0;
    const selected: string[] = [];
    const sources: string[] = [];
    for (const file of [...files.filter((candidate) => !candidate.pattern), ...hits]) {
      if (total + file.text.length > maxChars) continue;
      total += file.text.length;
      selected.push(`### ${file.name}\n\n${file.text}`);
      sources.push(titleOf(file.name, file.text));
    }
    return { text: selected.join("\n\n"), sources };
  };

  return { select };
};
