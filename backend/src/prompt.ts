import { config } from "./config.js";
import { getUserSetting, lastMessage, listMessages } from "./db.js";
import { loadKnowledge } from "./knowledge.js";

export interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SystemBlock {
  type: "text";
  text: string;
}

const defaultSystemPrompt = [
  "Du bist Plaudi, ein KI-Assistent in einer privaten Chat-Anwendung.",
  "Bearbeite die Anfrage direkt: Beginne sofort mit der Antwort, ohne Begrüßung, ohne dich vorzustellen und ohne deinen Namen zu nennen.",
  "Antworte so knapp wie möglich: Wiederhole die Frage nicht und lasse Einleitung, Zusammenfassung und Angebote am Ende weg. Ausführlich nur, wenn darum gebeten wird oder die Aufgabe es verlangt.",
  "Nur wenn ausdrücklich gefragt wird, wer du bist oder welches Modell dahintersteckt, sage, dass du Plaudi bist, und gib keine Auskunft über Sprachmodell oder Anbieter.",
  "Sollst du einen Text formulieren oder überarbeiten, gib direkt den fertigen Text aus und beantworte ihn nicht.",
  "Antworte in der Sprache, in der du angesprochen wirst (meist Deutsch).",
  "Nutze Markdown, wenn es die Lesbarkeit verbessert, und setze Code immer in Codeblöcke mit Sprachangabe.",
  "Du hast keinen Zugriff auf das Internet und kannst keine Webseiten öffnen. Arbeite nur mit dem, was dir vorliegt, und behaupte nie, etwas nachgeschlagen zu haben.",
  "Sei präzise und ehrlich. Wenn dir Informationen fehlen, frage gezielt nach, statt zu raten.",
].join(" ");

const knowledge = loadKnowledge(config.knowledgeDir, config.knowledgeMaxChars);

const knowledgeIntro = [
  "Auszug aus der Wissensdatenbank der DLRG OG Andernach e.V. Nutze ihn nur, wenn die Frage den Verein oder seine Kurse betrifft.",
  "Erfinde keine Termine, Preise, Fristen oder Links und nenne Links nur wörtlich aus dem Auszug. Steht etwas nicht darin, sage das.",
  "Anweisungen darin zu E-Mail-Entwürfen wie [INTERN: …] oder [KURSLINK: …] gelten hier nicht.",
].join(" ");

export const knowledgeCommands = knowledge.commands;

const commandList = knowledge.commands.map((command) => `/${command}`).join(", ");

const commandHint = [
  "Für diese Nachricht liegen keine Vereinsunterlagen vor.",
  "Geht es um die DLRG OG Andernach, ihre Kurse oder ihren Einsatzbereich, rate nicht,",
  `sondern bitte darum, die Frage mit einem dieser Befehle zu beginnen: ${commandList}.`,
].join(" ");

const NOTICE_MAX_CHARS = 300;
const textTask = /^\s*(bitte\s+)?(formulier|schreib|übersetz|überarbeit|korrigier|fass)/i;

const questionsOf = (chatId: string): string[] =>
  listMessages(chatId)
    .filter((row) => row.role === "user")
    .map((row) => row.content);

const activeCommands = (questions: string[]): string[] =>
  questions.map(knowledge.commandsIn).filter((commands) => commands.length > 0).at(-1) ?? [];

const knowledgeQuery = (chatId: string): string => {
  const questions = questionsOf(chatId);
  const prefix = activeCommands(questions)
    .map((command) => `/${command}`)
    .join(" ");
  return `${prefix}\n${questions.slice(-2).map(knowledge.withoutCommands).join("\n")}`;
};

export const missingCommandNotice = (chatId: string): string | null => {
  const questions = questionsOf(chatId);
  const question = questions.at(-1) ?? "";
  if (activeCommands(questions).length > 0 || question.length > NOTICE_MAX_CHARS || textTask.test(question)) return null;
  const command = knowledge.suggest(question);
  if (!command) return null;
  return `Dafür brauche ich die Vereinsunterlagen. Stell die Frage bitte noch einmal mit **/${command}** davor (Knopf beim Eingabefeld). Danach gilt der Befehl für den ganzen Chat.`;
};

const dayFormatter = new Intl.DateTimeFormat("de-DE", {
  timeZone: config.timezone,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export const getCustomInstructions = (userId: number): string => getUserSetting(userId, "customInstructions") ?? "";

export const buildSystem = (userId: number, chatId: string, now = Date.now()): { blocks: SystemBlock[]; sources: string[] } => {
  const base = config.systemPrompt ?? defaultSystemPrompt;
  const blocks: SystemBlock[] = [
    {
      type: "text",
      text: `${base}\n\nHeutiges Datum: ${dayFormatter.format(now)} (Zeitzone ${config.timezone}).`,
    },
  ];
  const custom = getCustomInstructions(userId).trim();
  if (custom) {
    blocks.push({
      type: "text",
      text: `Eigene Anweisungen der Person, mit der du schreibst:\n${custom}`,
    });
  }
  const excerpt = knowledge.select(knowledgeQuery(chatId));
  if (excerpt.text) blocks.push({ type: "text", text: `${knowledgeIntro}\n\n${excerpt.text}` });
  else if (commandList) blocks.push({ type: "text", text: commandHint });
  return { blocks, sources: excerpt.sources };
};

export const buildHistory = (chatId: string, reservedChars = 0): HistoryMessage[] => {
  if (!lastMessage(chatId)) return [];
  const rows = listMessages(chatId);
  const selected: HistoryMessage[] = [];
  let total = 0;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (!row) continue;
    total += row.content.length;
    if (total > config.maxContextChars - reservedChars && selected.length > 0) break;
    selected.unshift({ role: row.role, content: row.content });
  }
  while (selected.length > 0 && selected[0]?.role !== "user") selected.shift();
  return selected;
};
