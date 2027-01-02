import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { AuthUser, Settings } from "../types";
import { Modal } from "./Modal";
import { PasswordField } from "./PasswordField";
import { SecondFactor } from "./SecondFactor";

interface SettingsDialogProps {
  user: AuthUser;
  settings: Settings;
  onSave: (settings: Settings) => void;
  onClose: () => void;
}

const MAX_INSTRUCTIONS = 4000;

export const SettingsDialog = ({ user, settings, onSave, onClose }: SettingsDialogProps) => {
  const [instructions, setInstructions] = useState(settings.customInstructions);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [pwMessage, setPwMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const changePassword = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (next !== repeat) {
      setPwMessage({ ok: false, text: "Die neuen Passwörter stimmen nicht überein." });
      return;
    }
    setPwBusy(true);
    setPwMessage(null);
    try {
      await api.changePassword(current, next);
      setPwMessage({ ok: true, text: "Passwort geändert. Andere Geräte wurden abgemeldet." });
      setCurrent("");
      setNext("");
      setRepeat("");
    } catch (failure) {
      setPwMessage({ ok: false, text: failure instanceof Error ? failure.message : "Passwort konnte nicht geändert werden." });
    } finally {
      setPwBusy(false);
    }
  };

  const logoutEverywhere = (): void => {
    void api.logoutAll().finally(() => window.location.assign("/"));
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await api.saveSettings({ customInstructions: instructions });
      onSave(saved);
      onClose();
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : "Speichern fehlgeschlagen.");
    } finally {
      setSaving(false);
    }
  };

  const dirty = instructions !== settings.customInstructions;

  return (
    <Modal
      title="Einstellungen"
      onClose={onClose}
      footer={
        <>
          {saveError ? <span className="over">{saveError}</span> : <span />}
          <div className="footer-buttons">
            <button type="button" className="secondary" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={() => void save()} disabled={saving || !dirty}>
              {saving ? "Speichere…" : "Speichern"}
            </button>
          </div>
        </>
      }
    >
      <section>
        <h3>Eigene Anweisungen</h3>
        <p className="hint">Gelten für alle Chats, zum Beispiel Anrede, Tonfall oder Hintergrundwissen über dich.</p>
        <textarea
          data-autofocus
          value={instructions}
          maxLength={MAX_INSTRUCTIONS}
          rows={6}
          placeholder="Zum Beispiel: Antworte kurz und duze mich."
          onChange={(event) => setInstructions(event.target.value)}
        />
        <div className="counter">
          {instructions.length} / {MAX_INSTRUCTIONS}
        </div>
      </section>

      <section>
        <h3>Konto</h3>
        <p className="hint">Angemeldet als {user.email}.</p>
        <form className="pw-form" onSubmit={(event) => void changePassword(event)}>
          <PasswordField label="Aktuelles Passwort" value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordField label="Neues Passwort" value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordField label="Neues Passwort wiederholen" value={repeat} onChange={setRepeat} autoComplete="new-password" />
          {pwMessage ? <p className={pwMessage.ok ? "hint" : "over"}>{pwMessage.text}</p> : null}
          <button type="submit" className="secondary fit" disabled={!current || !next || !repeat || pwBusy}>
            Passwort ändern
          </button>
        </form>
        <SecondFactor />
        <button type="button" className="secondary fit" onClick={logoutEverywhere}>
          Auf allen Geräten abmelden
        </button>
      </section>

    </Modal>
  );
};
