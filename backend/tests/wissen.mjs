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

fs.rmSync(dir, { recursive: true, force: true });
console.log("Wissensauswahl funktioniert");
