import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadKnowledge } from "../dist/knowledge.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plaudi-wissen-"));
const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
write("alle__00_regeln.md", "E-Mail-Regeln");
write("alle__01_verein.md", "Vereinsdaten");
write("ausbildung__crash.md", "Crashkurs-Wissen\n[PLATZHALTER: offen]");
write("ausbildung__training.md", "Trainingszeiten");
write("psg__psg.md", "Hilfe und Ansprechpersonen");
write("ohne__muster.md", "Nie laden");
write("themen.json", JSON.stringify({ dlrg: { "ausbildung/crash.md": "crash", "ausbildung/training.md": { muster: "training" } } }));
write("plaudi.json", JSON.stringify({ profil: "dlrg", allgemein: "dlrg", ausschliessen: ["alle/00_regeln.md"], themen: { "psg/psg.md": "prävention" } }));

const knowledge = loadKnowledge(dir, 1000);
const select = (question) => knowledge.select(question).text;
assert.deepEqual(knowledge.select("Reverse Proxy").sources, []);
assert.equal(knowledge.select("crash").sources.length, 2);
assert.equal(select("Was ist ein Reverse Proxy?"), "");
assert.match(select("Wann ist der Crashkurs?"), /Vereinsdaten[\s\S]*Crashkurs-Wissen/);
assert.doesNotMatch(select("Wann ist der Crashkurs?"), /Trainingszeiten|PLATZHALTER|E-Mail-Regeln/);
assert.match(select("Wer hilft bei Prävention?"), /Ansprechpersonen/);
assert.match(select("Was macht die DLRG?"), /Vereinsdaten/);
assert.doesNotMatch(select("Was macht die DLRG?"), /Crashkurs|Trainingszeiten|Nie laden/);
assert.doesNotMatch(loadKnowledge(dir, 30).select("crash training training").text, /Crashkurs-Wissen/);
assert.equal(loadKnowledge(undefined, 1000).select("crash").text, "");

const vorn = knowledge.select("crash training training").text;
const hinten = knowledge.select("crash crash training").text;
assert.equal(vorn, hinten, "Reihenfolge im Prompt hängt nicht von der Trefferzahl ab");

assert.deepEqual(knowledge.commands, []);
write("intern__tank.md", "Fahrzeugmappe");
write("einsatz__boot.md", "Bootswissen");
write("plaudi.json", JSON.stringify({ profil: "dlrg", allgemein: "dlrg", ausschliessen: ["alle/00_regeln.md"], themen: { "psg/psg.md": "prävention", "intern/tank.md": "tankkarte", "einsatz/boot.md": "boot" }, befehle: { dlrg: ["alle/", "ausbildung/", "psg/"], einsatz: ["intern/", "einsatz/"] } }));
const scoped = loadKnowledge(dir, 1000);
const ask = (question) => scoped.select(question).text;
assert.deepEqual(scoped.commands, ["dlrg", "einsatz"]);
assert.equal(ask("Wo liegt die Tankkarte bei der DLRG?"), "");
assert.equal(ask("Wo liegt /etc/einsatz/tankkarte?"), "");
assert.equal(ask("/einsatzplan Tankkarte"), "");
assert.match(ask("/einsatz Wo liegt die Tankkarte?"), /Fahrzeugmappe/);
assert.doesNotMatch(ask("/Einsatz Wo liegt die Tankkarte?"), /Bootswissen|Vereinsdaten/);
assert.match(ask("/einsatz Wo liegt die Tankkarte?\nUnd sonst?"), /Fahrzeugmappe/);
assert.match(ask("/einsatz Was muss ich beachten?"), /Fahrzeugmappe[\s\S]*Bootswissen/);
assert.match(ask("/dlrg Wann ist der Crashkurs?"), /Vereinsdaten[\s\S]*Crashkurs-Wissen/);
assert.doesNotMatch(ask("/dlrg Wo liegt die Tankkarte?"), /Fahrzeugmappe/);

assert.deepEqual(scoped.commandsIn("/einsatz und /DLRG"), ["einsatz", "dlrg"]);
assert.equal(scoped.withoutCommands("/einsatz Tank").trim(), "Tank");
assert.equal(scoped.suggest("funkrufname"), null, "ohne Block hinweis kein Hinweis");
write("plaudi.json", JSON.stringify({ profil: "dlrg", allgemein: "dlrg", befehle: { einsatz: ["einsatz/"], dlrg: ["alle/"] }, themen: { "einsatz/boot.md": "boot" }, hinweis: { einsatz: "funkrufname|\\bboote\\b", dlrg: "dlrg|crashkurs", fehlt: "x" } }));
const hinted = loadKnowledge(dir, 1000);
assert.equal(hinted.suggest("welche Funkrufnamen haben die Boote"), "einsatz");
assert.equal(hinted.suggest("Wann ist der Crashkurs der DLRG?"), "dlrg");
assert.equal(hinted.suggest("Was sind die Voraussetzungen für ein Studium?"), null);

process.env.KNOWLEDGE_DIR = dir;
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "plaudi-befehl-"));
const db = await import("../dist/db.js");
const { buildSystem, missingCommandNotice } = await import("../dist/prompt.js");
const user = db.createUser("befehl@example.com", "user");
const chatWith = (...questions) => {
  const chat = db.createChat(user.id, "t");
  for (const content of questions) db.insertMessage({ chat_id: chat.id, role: "user", content });
  return chat.id;
};
const sourcesOf = (...questions) => buildSystem(user.id, chatWith(...questions)).sources;
assert.deepEqual(sourcesOf("welche Funkrufnamen haben die Boote"), []);
assert.match(missingCommandNotice(chatWith("welche Funkrufnamen haben die Boote")), /\/einsatz/);
assert.ok(sourcesOf("/einsatz Boote", "danke", "und sonst?", "welche Funkrufnamen haben die Boote").length > 0);
assert.equal(missingCommandNotice(chatWith("/einsatz Boote", "danke", "welche Funkrufnamen haben die Boote")), null);
assert.deepEqual(sourcesOf("/einsatz Boote", "/dlrg Verein"), sourcesOf("/dlrg Verein"), "der letzte Befehl gilt");
assert.equal(missingCommandNotice(chatWith("Formuliere freundlich: der Crashkurs fällt aus")), null);
assert.equal(missingCommandNotice(chatWith(`crashkurs ${"x".repeat(400)}`)), null);
db.closeDb();

fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
fs.rmSync(dir, { recursive: true, force: true });
console.log("Wissensauswahl funktioniert");
