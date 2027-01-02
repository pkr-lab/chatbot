import Database from "better-sqlite3";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = 3320;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "plaudi-2fa-"));
process.env.DATA_DIR = dataDir;
const { totpAt, base32Encode, matchTotp, deviceFamily } = await import("../dist/second-factor.js");

const ADMIN = "admin@example.com";
const ADMIN_PW = "Sehr-Sicheres-Passwort-1";
const USER = "nutzer@example.com";
const USER_PW = "Kaffee-Tasse-Morgen-2026!";
const PC = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/20.0 Mobile Safari/604.1";
const mails = [];
const results = { pass: 0, fail: 0 };
const check = (name, condition, detail = "") => {
  results[condition ? "pass" : "fail"] += 1;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition || !detail ? "" : `  -> ${detail}`}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sink = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    mails.push(JSON.parse(raw));
    res.writeHead(200).end("ok");
  });
});

let ip = 0;
class Client {
  constructor(agent = PC) {
    this.agent = agent;
    this.ip = `10.2.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
    this.jar = new Map();
  }

  take(other, name) {
    this.jar.set(name, other.jar.get(name));
    return this;
  }

  async call(method, url, body, headers = {}) {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(BASE + url, {
      method,
      headers: { "X-Forwarded-For": this.ip, "User-Agent": this.agent, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.getSetCookie();
    for (const line of set) {
      const [name, value] = line.split(";")[0].split("=");
      if (value) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    const data = await response.json().catch(() => null);
    return { status: response.status, data, set };
  }

  get session() {
    return this.call("GET", "/api/chats").then((response) => response.status);
  }
}

const SESSION = "plaudi_session";
const DEVICE = "plaudi_device";

const waitMail = async (to, since, pattern) => {
  for (let index = 0; index < 50; index += 1) {
    const mail = mails.slice(since).reverse().find((entry) => entry.to === to && pattern.test(entry.text));
    if (mail) return mail.text.match(pattern)[1];
    await sleep(100);
  }
  return null;
};

const lastLogin = new Map();
const password = async (client, email, secret) => {
  await sleep(Math.max(0, 1100 - (Date.now() - (lastLogin.get(email) ?? 0))));
  const since = mails.length;
  const response = await client.call("POST", "/api/auth/login", { email, password: secret });
  if (response.data?.step === "code") lastLogin.set(email, Date.now());
  if (response.data?.method === "mail") response.code = await waitMail(email, since, /\b(\d{6})\b/);
  return response;
};
const verify = (client, email, code, challenge, remember = false) => client.call("POST", "/api/auth/verify", { email, code, challenge, remember });
const mailLogin = async (client, email, secret, remember = false) => {
  const step = await password(client, email, secret);
  if (step.data?.step !== "code") return step;
  return verify(client, email, step.code, step.data.challenge, remember);
};
const resetByMail = async (email, next) => {
  const since = mails.length;
  await sleep(1100);
  await new Client().call("POST", "/api/auth/forgot", { email });
  const token = await waitMail(email, since, /#token=([A-Za-z0-9_-]+)/);
  return new Client().call("POST", "/api/auth/reset", { token, password: next });
};
const deviceWorks = async (client, email, secret) => {
  const probe = new Client(client.agent).take(client, DEVICE);
  const response = await password(probe, email, secret);
  if (response.data?.step === "done") client.take(probe, DEVICE);
  return response.data?.step === "done";
};

let server = null;
let log = "";
const start = async (extra = {}) => {
  server = spawn("node", ["dist/index.js"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, PUBLIC_DIR: "/nonexistent", ADMIN_EMAIL: ADMIN, ADMIN_PASSWORD: ADMIN_PW, PUBLIC_URL: BASE, MAIL_TRANSPORT: "webhook", MAIL_WEBHOOK_URL: "http://127.0.0.1:3321/m", OLLAMA_URL: "http://127.0.0.1:9", TRUST_PROXY: "1", CODE_RESEND_SECONDS: "1", CODE_REQUESTS_PER_HOUR: "200", ...extra },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => (log += chunk));
  server.stderr.on("data", (chunk) => (log += chunk));
  for (let index = 0; index < 80; index += 1) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      await sleep(250);
    }
  }
  throw new Error(`Server startet nicht:\n${log}`);
};
const stop = async () => {
  server.kill("SIGTERM");
  await new Promise((resolve) => server.once("exit", resolve));
};
const step = () => Math.floor(Date.now() / 30000);
const calmStep = async () => {
  if (30000 - (Date.now() % 30000) < 8000) await sleep(30000 - (Date.now() % 30000) + 200);
};

const run = async () => {
  await new Promise((resolve) => sink.listen(3321, "127.0.0.1", resolve));

  console.log("== Bausteine ==");
  const rfc = base32Encode(Buffer.from("12345678901234567890"));
  check("TOTP entspricht den Testwerten aus RFC 6238", [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [2000000000, "279037"]].every(([time, code]) => totpAt(rfc, Math.floor(time / 30)) === code));
  check("Benutzter Zeitschritt gilt nicht erneut", matchTotp(rfc, "287082", 1, 59000) === null && matchTotp(rfc, "287082", 0, 59000) === 1);
  check("Zwei Schritte alte Codes werden abgelehnt", matchTotp(rfc, "287082", 0, 59000 + 60000) === null);
  check("Gerätetyp unterscheidet PC und Telefon, nicht die Browserversion", deviceFamily(PC) !== deviceFamily(PHONE) && deviceFamily(PC) === deviceFamily(PC.replace("150.0", "151.0")));

  await start();
  const admin = new Client();
  check("Admin-Anmeldung", (await mailLogin(admin, ADMIN, ADMIN_PW)).status === 200);
  let since = mails.length;
  await admin.call("POST", "/api/admin/users", { email: USER });
  const invite = await waitMail(USER, since, /#token=([A-Za-z0-9_-]+)/);
  await new Client().call("POST", "/api/auth/reset", { token: invite, password: USER_PW });

  console.log("\n== Gerät merken ==");
  const home = new Client();
  const plain = await mailLogin(home, USER, USER_PW);
  check("Ohne Haken wird nichts gemerkt", plain.status === 200 && !home.jar.has(DEVICE), JSON.stringify(plain));
  await home.call("POST", "/api/auth/logout");
  since = mails.length;
  const remembered = await mailLogin(home, USER, USER_PW, true);
  const flags = remembered.set.find((line) => line.startsWith(`${DEVICE}=`)) ?? "";
  check("Geräte-Cookie ist HttpOnly, SameSite=Strict und befristet", /HttpOnly/i.test(flags) && /SameSite=Strict/i.test(flags) && /Max-Age=2592000/.test(flags), flags);
  check("Mail über das neue Gerät", Boolean(await waitMail(USER, since, /(neues Gerät)/)));
  await home.call("POST", "/api/auth/logout");
  const onlyCookie = new Client().take(home, DEVICE);
  check("Geräte-Cookie allein öffnet nichts", (await onlyCookie.session) === 401);
  check("Falsches Passwort mit Geräte-Cookie -> 401", (await password(onlyCookie, USER, "falsch-falsch-1")).status === 401);
  const before = home.jar.get(DEVICE);
  since = mails.length;
  const second = await password(home, USER, USER_PW);
  check("Gemerktes Gerät: Passwort genügt", second.data?.step === "done" && (await home.session) === 200, JSON.stringify(second.data));
  check("Dabei wird kein Code verschickt", !mails.slice(since).some((mail) => /Anmeldecode/.test(mail.text)));
  check("Geräte-Token wird bei jeder Anmeldung getauscht", home.jar.get(DEVICE) !== before);
  check("Fremdes Gerät ohne Cookie braucht den Code", (await password(new Client(), USER, USER_PW)).data.step === "code");
  check("Gemerktes Gerät gilt nicht für ein anderes Konto", (await password(new Client().take(home, DEVICE), ADMIN, ADMIN_PW)).data.step === "code");

  console.log("\n== Kopierte Cookies ==");
  const thiefSession = new Client(PHONE).take(home, SESSION);
  check("Sitzungs-Cookie auf anderem Gerätetyp -> 401", (await thiefSession.session) === 401);
  check("Und die Sitzung ist danach beendet", (await home.session) === 401);
  await password(home, USER, USER_PW);
  const thiefDevice = new Client(PHONE).take(home, DEVICE);
  check("Geräte-Cookie auf anderem Gerätetyp verlangt den Code", (await password(thiefDevice, USER, USER_PW)).data.step === "code");
  check("Und das Geräte-Merkmal ist danach ungültig", !(await deviceWorks(home, USER, USER_PW)));
  await mailLogin(home, USER, USER_PW, true);
  const clone = new Client().take(home, DEVICE);
  const cloned = await password(clone, USER, USER_PW);
  check("Kopie im selben Browsertyp kommt nur mit Passwort durch", cloned.data.step === "done", JSON.stringify(cloned.data));
  since = mails.length;
  const original = await password(home, USER, USER_PW);
  check("Danach fällt die Kopie beim echten Gerät auf", original.data.step === "code", JSON.stringify(original.data));
  check("Alle Sitzungen der Kopie sind beendet", (await clone.session) === 401);
  check("Auch das Merkmal der Kopie ist ungültig", !(await deviceWorks(clone, USER, USER_PW)));
  check("Der Benutzer wird per Mail gewarnt", Boolean(await waitMail(USER, since, /(verbrauchtes Geräte-Merkmal)/)));

  console.log("\n== Widerruf ==");
  const trust = async () => {
    const client = new Client();
    await mailLogin(client, USER, USER_PW, true);
    return client;
  };
  let device = await trust();
  await device.call("POST", "/api/auth/devices/forget");
  check("„Geräte vergessen“", !(await deviceWorks(device, USER, USER_PW)));
  device = await trust();
  let keep = new Client().take(device, DEVICE);
  await device.call("POST", "/api/auth/logout-all");
  check("Auf allen Geräten abmelden vergisst Geräte", !(await deviceWorks(keep, USER, USER_PW)));
  device = await trust();
  keep = new Client().take(device, DEVICE);
  await device.call("POST", "/api/auth/password", { current: USER_PW, next: `${USER_PW}x` });
  check("Passwortwechsel vergisst Geräte", !(await deviceWorks(keep, USER, `${USER_PW}x`)));
  const userId = (await admin.call("GET", "/api/admin/users")).data.find((user) => user.email === USER).id;
  const resetByAdmin = async (next) => {
    const link = (await admin.call("POST", `/api/admin/users/${userId}/reset-password`)).data.link;
    return new Client().call("POST", "/api/auth/reset", { token: link.split("#token=")[1], password: next });
  };
  await resetByAdmin(USER_PW);
  device = await trust();
  check("Passwort-Reset per Mail vergisst Geräte", (await resetByMail(USER, `${USER_PW}y`)).status === 200 && !(await deviceWorks(device, USER, `${USER_PW}y`)));
  await resetByAdmin(USER_PW);
  device = await trust();
  await resetByAdmin(USER_PW);
  check("Passwort-Reset durch den Admin vergisst Geräte", !(await deviceWorks(device, USER, USER_PW)));

  console.log("\n== Authenticator einrichten ==");
  for (const url of ["/api/auth/totp/setup", "/api/auth/totp/enable", "/api/auth/totp/disable", "/api/auth/devices/forget"]) {
    check(`POST ${url} ohne Anmeldung -> 401`, (await new Client().call("POST", url, {})).status === 401);
  }
  check("GET /api/auth/security ohne Anmeldung -> 401", (await new Client().call("GET", "/api/auth/security")).status === 401);
  const owner = await trust();
  const other = await trust();
  check("Fremde Origin -> 403", (await owner.call("POST", "/api/auth/totp/setup", { password: USER_PW }, { Origin: "https://evil.example" })).status === 403);
  check("Einrichten ohne richtiges Passwort -> 403", (await owner.call("POST", "/api/auth/totp/setup", { password: "falsch-falsch-1" })).status === 403);
  const setup = await owner.call("POST", "/api/auth/totp/setup", { password: USER_PW });
  const secret = setup.data.secret;
  check("Schlüssel, otpauth-Adresse und QR-Bild", /^[A-Z2-7]{32}$/.test(secret) && setup.data.uri.startsWith("otpauth://totp/Plaudi:") && setup.data.qr.startsWith("data:image/gif;base64,"));
  const oldStep = await password(new Client(), USER, USER_PW);
  const oldCode = oldStep.code;
  await calmStep();
  const good = totpAt(secret, step());
  check("Falscher Code schaltet nicht um", (await owner.call("POST", "/api/auth/totp/enable", { code: good === "000000" ? "111111" : "000000" })).status === 403);
  const enabled = await owner.call("POST", "/api/auth/totp/enable", { code: totpAt(secret, step() - 1) });
  const recovery = enabled.data.recoveryCodes ?? [];
  check("Richtiger Code schaltet um und liefert 8 Codes", enabled.status === 200 && recovery.length === 8, JSON.stringify(enabled.data));
  check("Eigene Sitzung bleibt, andere enden", (await owner.session) === 200 && (await other.session) === 401);
  check("Gemerkte Geräte werden vergessen", (await owner.call("GET", "/api/auth/security")).data.devices === 0);
  check("Vorher verschickter Mail-Code ist wertlos", (await verify(new Client(), USER, oldCode, oldStep.data.challenge)).status !== 200);

  console.log("\n== Anmelden mit der App ==");
  await sleep(1100);
  since = mails.length;
  const phone = new Client(PHONE);
  let challenge = await password(phone, USER, USER_PW);
  check("Code-Schritt verlangt die App", challenge.data.method === "totp");
  await sleep(300);
  check("Es geht keine Mail raus", !mails.slice(since).some((mail) => /Anmeldecode/.test(mail.text)));
  await calmStep();
  const code = totpAt(secret, step());
  check("App-Code meldet an", (await verify(phone, USER, code, challenge.data.challenge, true)).status === 200);
  const replay = new Client();
  challenge = await password(replay, USER, USER_PW);
  check("Derselbe App-Code gilt kein zweites Mal", (await verify(replay, USER, code, challenge.data.challenge)).status === 401);
  check("Ohne Challenge nützt ein gültiger Code nichts", (await verify(new Client(), USER, totpAt(secret, step() + 1), "x".repeat(43))).status === 401);
  check("Wiederherstellungscode meldet an", (await verify(replay, USER, recovery[0].toLowerCase(), challenge.data.challenge)).status === 200);
  const again = new Client();
  challenge = await password(again, USER, USER_PW);
  check("Wiederherstellungscode nur einmal", (await verify(again, USER, recovery[0], challenge.data.challenge)).status === 401);
  await verify(again, USER, "000000", challenge.data.challenge);
  const third = await verify(again, USER, "000001", challenge.data.challenge);
  check("3 falsche App-Codes sperren die Adresse", third.status === 423, String(third.status));
  check("Gesperrt hilft auch ein Wiederherstellungscode nicht", (await verify(again, USER, recovery[1], challenge.data.challenge)).status === 423);

  console.log("\n== Postfach übernommen ==");
  const mailThief = new Client();
  await resetByMail(USER, "Vom-Dieb-gesetztes-Wort-7");
  challenge = await password(mailThief, USER, "Vom-Dieb-gesetztes-Wort-7");
  check("Neues Passwort per Mail schaltet die App nicht ab", challenge.data.method === "totp");
  const failures = [];
  for (let round = 0; round < 4; round += 1) {
    await resetByAdmin(USER_PW);
    const guesser = new Client();
    const attempt = await password(guesser, USER, USER_PW);
    for (let index = 0; index < 3; index += 1) failures.push(await verify(guesser, USER, "000000", attempt.data.challenge));
  }
  check("App-Code bleibt trotz Passwort-Reset und IP-Wechsel nach 10 Fehlern gesperrt", failures.at(-1).status === 423 && /Administrator/.test(failures.at(-1).data.error), JSON.stringify(failures.at(-1).data));
  await resetByAdmin(USER_PW);
  const blocked = new Client();
  const blockedStep = await password(blocked, USER, USER_PW);
  check("Auch ein richtiger Wiederherstellungscode hilft dann nicht", (await verify(blocked, USER, recovery[4], blockedStep.data.challenge)).status === 423);
  await admin.call("POST", `/api/admin/users/${userId}/unlock`);
  check("Admin entsperrt", (await verify(blocked, USER, recovery[4], blockedStep.data.challenge)).status === 200);
  await resetByAdmin(USER_PW);
  check("Auch der Admin-Reset des Passworts lässt die App an", (await password(new Client(), USER, USER_PW)).data.method === "totp");

  console.log("\n== Zurück auf Mail ==");
  let trusted = await password(phone, USER, USER_PW);
  await verify(phone, USER, recovery[1], trusted.data.challenge, true);
  await phone.call("POST", "/api/auth/logout");
  trusted = await password(phone, USER, USER_PW);
  check("Gemerktes Gerät gilt auch mit App", trusted.data.step === "done", JSON.stringify(trusted.data));
  const back = new Client();
  challenge = await password(back, USER, USER_PW);
  await verify(back, USER, recovery[2], challenge.data.challenge);
  check("Abschalten ohne Passwort -> 403", (await back.call("POST", "/api/auth/totp/disable", { password: "falsch-falsch-1", code: recovery[3] })).status === 403);
  check("Abschalten ohne App-Code -> 403", (await back.call("POST", "/api/auth/totp/disable", { password: USER_PW, code: "000000" })).status === 403);
  const database = new Database(path.join(dataDir, "chatbot.sqlite"), { readonly: true });
  const dump = JSON.stringify([database.prepare("SELECT * FROM users").all(), database.prepare("SELECT * FROM recovery_codes").all(), database.prepare("SELECT * FROM trusted_devices").all()]);
  database.close();
  check("Schlüssel, Codes und Geräte-Token stehen nicht im Klartext in der Datenbank", !dump.includes(secret) && !recovery.some((entry) => dump.includes(entry.replaceAll("-", ""))) && !dump.includes(back.jar.get(SESSION)));
  check("Nichts davon steht im Log", !log.includes(secret) && !recovery.some((entry) => log.includes(entry)));

  console.log("\n== Selbst abschalten ==");
  check("Abschalten mit Passwort und Code", (await back.call("POST", "/api/auth/totp/disable", { password: USER_PW, code: recovery[3] })).status === 200);
  check("Danach ist das gemerkte Gerät vergessen", (await password(phone, USER, USER_PW)).data.method === "mail");
  const renewed = (await back.call("POST", "/api/auth/totp/setup", { password: USER_PW })).data.secret;
  await calmStep();
  check("Neu einrichten ergibt einen neuen Schlüssel", renewed !== secret && (await back.call("POST", "/api/auth/totp/enable", { code: totpAt(renewed, step()) })).status === 200);

  console.log("\n== Admin setzt den zweiten Faktor zurück ==");
  const list = (await admin.call("GET", "/api/admin/users")).data;
  const target = list.find((user) => user.email === USER);
  const self = list.find((user) => user.email === ADMIN);
  check("Admin sieht die Art, aber kein Geheimnis", target.second_factor === "totp" && !JSON.stringify(list).includes("totp_secret"));
  check("Benutzer darf das nicht", (await back.call("POST", `/api/admin/users/${self.id}/reset-second-factor`)).status === 403);
  check("Nicht beim eigenen Konto", (await admin.call("POST", `/api/admin/users/${self.id}/reset-second-factor`)).status === 400);
  check("Zurücksetzen", (await admin.call("POST", `/api/admin/users/${target.id}/reset-second-factor`)).status === 200);
  check("Dessen Sitzungen enden", (await back.session) === 401);
  await admin.call("POST", `/api/admin/users/${target.id}/unlock`);
  challenge = await password(new Client(), USER, USER_PW);
  check("Danach wieder Code per Mail", challenge.data.method === "mail", JSON.stringify(challenge.data));

  console.log("\n== Ablauf des Geräte-Merkmals ==");
  await stop();
  await start({ DEVICE_TRUST_DAYS: "0.00004" });
  const short = await trust();
  await sleep(4500);
  check("Abgelaufenes Merkmal verlangt wieder den Code", !(await deviceWorks(short, USER, USER_PW)));
};

try {
  await run();
} finally {
  await stop().catch(() => {});
  sink.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nErgebnis: ${results.pass} bestanden, ${results.fail} fehlgeschlagen`);
process.exit(results.fail ? 1 : 0);
