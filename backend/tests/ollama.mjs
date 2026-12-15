import http from "node:http";

const results = { pass: 0, fail: 0 };
const check = (name, condition, detail = "") => {
  if (condition) results.pass += 1;
  else results.fail += 1;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition || !detail ? "" : `  -> ${detail}`}`);
};

const OLLAMA_PORT = 3410;
const WAKE_PORT = 3411;
const WAKE_TOKEN = "wake-token-test";

const state = { awake: false, loaded: false, wakeCalls: [], chatBodies: [], preloads: 0, mode: "ok", wakeStatus: 200, wakeEffect: true };

const readBody = (req) =>
  new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => resolve(raw));
  });

const ollama = http.createServer(async (req, res) => {
  if (req.url === "/api/tags") {
    if (!state.awake) return res.writeHead(503).end("sleeping");
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ models: [] }));
  }
  if (!state.awake) return res.writeHead(503).end("sleeping");
  if (req.url === "/api/ps") {
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ models: state.loaded ? [{ name: "testmodel:1b" }] : [] }));
  }
  if (req.url === "/api/chat") {
    const body = JSON.parse(await readBody(req));
    state.chatBodies.push(body);
    if (state.mode === "missing") return res.writeHead(404).end(JSON.stringify({ error: "model not found" }));
    if (body.messages.length === 0) {
      state.preloads += 1;
      state.loaded = true;
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ done: true }));
    }
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    const lines = [
      { message: { role: "assistant", thinking: "Ich überlege. " }, done: false },
      { message: { role: "assistant", content: "Hallo " }, done: false },
    ];
    for (const line of lines) res.write(JSON.stringify(line) + "\n");
    if (state.mode === "hang") return;
    const rest = JSON.stringify({ message: { role: "assistant", content: "Welt" }, done: false }) + "\n" + JSON.stringify({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop", prompt_eval_count: 42, eval_count: 7 }) + "\n";
    res.write(rest.slice(0, 20));
    return void setTimeout(() => res.end(rest.slice(20)), 50);
  }
  res.writeHead(404).end();
});

const wake = http.createServer(async (req, res) => {
  const body = JSON.parse((await readBody(req)) || "{}");
  state.wakeCalls.push({ url: req.url, auth: req.headers.authorization, body });
  if (req.headers.authorization !== `Bearer ${WAKE_TOKEN}`) return res.writeHead(401).end("{}");
  if (state.wakeStatus !== 200) return res.writeHead(state.wakeStatus).end("{}");
  if (state.wakeEffect) setTimeout(() => (state.awake = true), 300);
  res.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
});

await new Promise((resolve) => ollama.listen(OLLAMA_PORT, "127.0.0.1", resolve));
await new Promise((resolve) => wake.listen(WAKE_PORT, "127.0.0.1", resolve));

process.env.AI_BACKEND = "ollama";
process.env.OLLAMA_URL = `http://127.0.0.1:${OLLAMA_PORT}`;
process.env.OLLAMA_MODEL = "testmodel:1b";
process.env.OLLAMA_WAKE_URL = `http://127.0.0.1:${WAKE_PORT}/wake`;
process.env.OLLAMA_WAKE_TOKEN = WAKE_TOKEN;
process.env.OLLAMA_WAKE_TARGET = "ollama-pc";
process.env.OLLAMA_WAKE_POLL_MS = "100";
process.env.OLLAMA_WAKE_TIMEOUT_SECONDS = "1";
process.env.OLLAMA_NUM_CTX = "8192";
process.env.DATA_DIR = (await import("node:fs")).mkdtempSync((await import("node:os")).tmpdir() + "/plaudi-ollama-");
delete process.env.API_KEY;
delete process.env.API_KEYS;

const { config } = await import("../dist/config.js");
const { streamViaOllama, OllamaError, OllamaAbortedError } = await import("../dist/ollama.js");

const run = async (signal = new AbortController().signal) => {
  const events = { text: "", thinking: "", status: [] };
  const result = await streamViaOllama({
    system: [{ type: "text", text: "Du bist Plaudi." }, { type: "text", text: "Eigene Anweisung." }],
    messages: [{ role: "user", content: "Hallo" }, { role: "assistant", content: "Hi" }, { role: "user", content: "Wie geht es?" }],
    signal,
    onText: (delta) => (events.text += delta),
    onThinking: (delta) => (events.thinking += delta),
    onSwitch() {},
  });
  return { result, events };
};

const reset = () => {
  Object.assign(state, { awake: false, loaded: false, wakeCalls: [], chatBodies: [], preloads: 0, mode: "ok", wakeStatus: 200, wakeEffect: true });
};

console.log("== Konfiguration ==");
check("Kontextbudget folgt num_ctx", config.maxContextChars === Math.floor((8192 - 4096) * 2.8), String(config.maxContextChars));

console.log("== Rechner schläft ==");
reset();
{
  const { result, events } = await run();
  check("Wake wurde einmal mit Token und Ziel aufgerufen", state.wakeCalls.length === 1 && state.wakeCalls[0].auth === `Bearer ${WAKE_TOKEN}` && state.wakeCalls[0].body.target === "ollama-pc", JSON.stringify(state.wakeCalls));
  check("Modell wurde vorgeladen", state.preloads === 1);
  check("Antworttext vollständig", result.text === "Hallo Welt" && events.text === "Hallo Welt", JSON.stringify(result.text));
  check("Statusmeldungen laufen über den Denken-Kanal", events.thinking.includes("geweckt") && events.thinking.includes("geladen"));
  check("Statusmeldungen stehen nicht im gespeicherten Denken", result.thinking === "Ich überlege. ", JSON.stringify(result.thinking));
  check("Tokenzahlen und Stoppgrund", result.inputTokens === 42 && result.outputTokens === 7 && result.stopReason === "end_turn");
  const chat = state.chatBodies.find((body) => body.messages.length > 0);
  check("System-Prompt kommt als erste Nachricht", chat.messages[0].role === "system" && chat.messages[0].content.includes("Du bist Plaudi.") && chat.messages[0].content.includes("Eigene Anweisung."));
  check("Verlauf in richtiger Reihenfolge", chat.messages.slice(1).map((m) => m.role).join() === "user,assistant,user");
  check("Kontext und Streaming gesetzt", chat.options.num_ctx === 8192 && chat.stream === true && chat.keep_alive === "30m");
}

console.log("== Rechner wach, Modell geladen ==");
reset();
state.awake = true;
state.loaded = true;
{
  const { result } = await run();
  check("Kein Wake, kein Vorladen", state.wakeCalls.length === 0 && state.preloads === 0);
  check("Antwort kommt trotzdem", result.text === "Hallo Welt");
}

console.log("== Fehlerfälle ==");
reset();
state.wakeStatus = 401;
{
  let error = null;
  try { await run(); } catch (e) { error = e; }
  check("Wake abgelehnt -> wake_failed", error instanceof OllamaError && error.kind === "wake_failed", String(error?.kind));
}
reset();
state.wakeEffect = false;
{
  let error = null;
  try { await run(); } catch (e) { error = e; }
  check("Rechner kommt nicht hoch -> not_waking", error instanceof OllamaError && error.kind === "not_waking", String(error?.kind));
}
reset();
state.awake = true;
state.mode = "missing";
{
  let error = null;
  try { await run(); } catch (e) { error = e; }
  check("Modell fehlt -> model_missing mit Hinweis", error instanceof OllamaError && error.kind === "model_missing" && error.message.includes("ollama pull"), String(error?.kind));
}

console.log("== Abbruch ==");
reset();
state.awake = true;
state.loaded = true;
state.mode = "hang";
{
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 400);
  let error = null;
  try { await run(controller.signal); } catch (e) { error = e; }
  check("Abbruch liefert Teilantwort", error instanceof OllamaAbortedError && error.partial.text === "Hallo ", JSON.stringify(error?.partial));
}

ollama.close();
wake.close();
ollama.closeAllConnections?.();
console.log(`\nErgebnis: ${results.pass} bestanden, ${results.fail} fehlgeschlagen`);
process.exit(results.fail ? 1 : 0);
