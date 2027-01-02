import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { SecurityState } from "../types";
import { PasswordField } from "./PasswordField";

type Step = "idle" | "password" | "scan" | "codes" | "disable";

export const SecondFactor = () => {
  const [state, setState] = useState<SecurityState | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = (): void => {
    api.security().then(setState).catch(() => setError("Die Anmeldeeinstellungen konnten nicht geladen werden."));
  };

  useEffect(reload, []);

  const show = (next: Step): void => {
    setStep(next);
    setPassword("");
    setCode("");
    setError(null);
  };

  const run = async (event: FormEvent, action: () => Promise<void>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Das hat nicht geklappt.");
    } finally {
      setBusy(false);
    }
  };

  const begin = (event: FormEvent): Promise<void> =>
    run(event, async () => {
      setSetup(await api.totpSetup(password));
      show("scan");
    });

  const enable = (event: FormEvent): Promise<void> =>
    run(event, async () => {
      setRecoveryCodes((await api.totpEnable(code.trim())).recoveryCodes);
      setSetup(null);
      show("codes");
      reload();
    });

  const disable = (event: FormEvent): Promise<void> =>
    run(event, async () => {
      await api.totpDisable(password, code.trim());
      show("idle");
      reload();
    });

  const forget = (): void => {
    void api.forgetDevices().then(reload).catch(() => setError("Die Geräte konnten nicht vergessen werden."));
  };

  if (!state) return error ? <p className="over">{error}</p> : null;

  const errorLine = error ? (
    <p className="over" role="alert">
      {error}
    </p>
  ) : null;

  const codeField = (label: string) => (
    <label>
      <span>{label}</span>
      <input value={code} autoComplete="one-time-code" spellCheck={false} maxLength={14} onChange={(event) => setCode(event.target.value)} />
    </label>
  );

  const cancel = (
    <button type="button" className="text-button" onClick={() => show("idle")}>
      Abbrechen
    </button>
  );

  return (
    <div className="second-factor">
      <h3>Zweiter Faktor</h3>
      <p className="hint">
        {state.method === "totp"
          ? `Authenticator-App. Noch ${state.recoveryLeft} Wiederherstellungscodes übrig.`
          : "Code per E-Mail. Sicherer ist eine Authenticator-App wie Google Authenticator oder Bitwarden."}
      </p>

      {step === "idle" ? (
        <button type="button" className="secondary fit" onClick={() => show(state.method === "totp" ? "disable" : "password")}>
          {state.method === "totp" ? "Zurück auf E-Mail-Codes" : "Authenticator-App einrichten"}
        </button>
      ) : null}

      {step === "password" ? (
        <form className="pw-form" onSubmit={(event) => void begin(event)}>
          <PasswordField label="Passwort zur Bestätigung" value={password} onChange={setPassword} autoComplete="current-password" />
          {errorLine}
          <button type="submit" className="secondary fit" disabled={!password || busy}>
            Weiter
          </button>
          {cancel}
        </form>
      ) : null}

      {step === "scan" && setup ? (
        <form className="pw-form" onSubmit={(event) => void enable(event)}>
          <p className="hint">Scanne den QR-Code mit der App. Auf demselben Telefon kannst du den Schlüssel von Hand eintragen.</p>
          <img className="qr" src={setup.qr} alt="QR-Code für die Authenticator-App" width={220} height={220} />
          <div className="link-box">
            <input readOnly value={setup.secret} aria-label="Schlüssel" onFocus={(event) => event.target.select()} />
            <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(setup.secret)}>
              Kopieren
            </button>
          </div>
          <a className="text-button" href={setup.uri}>
            In der App öffnen
          </a>
          {codeField("6-stelliger Code aus der App")}
          {errorLine}
          <button type="submit" className="primary fit" disabled={code.trim().length !== 6 || busy}>
            Aktivieren
          </button>
          {cancel}
        </form>
      ) : null}

      {step === "codes" ? (
        <div className="pw-form">
          <p className="over">
            Speichere diese Codes jetzt, sie werden nur einmal angezeigt. Jeder ersetzt einmal die App, falls das Telefon fehlt.
          </p>
          <pre className="recovery">{recoveryCodes.join("\n")}</pre>
          <button type="button" className="secondary fit" onClick={() => void navigator.clipboard.writeText(recoveryCodes.join("\n"))}>
            Codes kopieren
          </button>
          <button type="button" className="primary fit" onClick={() => show("idle")}>
            Ich habe sie gespeichert
          </button>
        </div>
      ) : null}

      {step === "disable" ? (
        <form className="pw-form" onSubmit={(event) => void disable(event)}>
          <PasswordField label="Passwort zur Bestätigung" value={password} onChange={setPassword} autoComplete="current-password" />
          {codeField("Code aus der App oder Wiederherstellungscode")}
          {errorLine}
          <button type="submit" className="secondary fit" disabled={!password || !code.trim() || busy}>
            Auf E-Mail-Codes umstellen
          </button>
          {cancel}
        </form>
      ) : null}

      <h3>Gemerkte Geräte</h3>
      <p className="hint">{state.devices === 0 ? "Keine. Jede Anmeldung braucht den zweiten Faktor." : `${state.devices} Gerät(e) melden sich nur mit dem Passwort an.`}</p>
      {state.devices > 0 ? (
        <button type="button" className="secondary fit" onClick={forget}>
          Alle Geräte vergessen
        </button>
      ) : null}
    </div>
  );
};
