import { useEffect, useState } from "react";
import { api } from "../api";
import type { AuthUser, ManagedUser } from "../types";

export const UserAdmin = ({ user }: { user: AuthUser }) => {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newAdmin, setNewAdmin] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; link?: string } | null>(null);

  useEffect(() => {
    api.users().then(setUsers).catch(() => setUserError("Benutzer konnten nicht geladen werden."));
  }, []);

  const guard = async (action: () => Promise<void>): Promise<void> => {
    setUserError(null);
    try {
      await action();
    } catch (failure) {
      setUserError(failure instanceof Error ? failure.message : "Aktion fehlgeschlagen.");
    }
  };

  const addUser = (): Promise<void> =>
    guard(async () => {
      const created = await api.addUser(newEmail, newAdmin ? "admin" : "user");
      setUsers((previous) => [...previous, created]);
      setNewEmail("");
      setNewAdmin(false);
    });

  const toggleRole = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      const updated = await api.setRole(target.id, target.role === "admin" ? "user" : "admin");
      setUsers((previous) => previous.map((item) => (item.id === updated.id ? updated : item)));
    });

  const removeUser = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      if (!window.confirm(`${target.email} entfernen? Alle Chats dieser Person werden gelöscht.`)) return;
      await api.removeUser(target.id);
      setUsers((previous) => previous.filter((item) => item.id !== target.id));
    });

  const reload = (): Promise<void> => api.users().then(setUsers);

  const resetUser = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      if (!window.confirm(`Passwort von ${target.email} zurücksetzen? Das alte Passwort wird sofort ungültig und alle Sitzungen enden.`)) return;
      const result = await api.resetUserPassword(target.id);
      setNotice({ text: `Zurücksetzen-Link per Mail an ${target.email} gesendet. Falls die Mail nicht ankommt, kannst du den Link selbst weitergeben:`, link: result.link });
      await reload();
    });

  const unlockUser = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      await api.unlockUser(target.id);
      await reload();
    });

  const resetFactor = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      if (!window.confirm(`Authenticator-App von ${target.email} entfernen? Danach kommt der Code wieder per Mail und alle Sitzungen enden.`)) return;
      await api.resetSecondFactor(target.id);
      await reload();
    });

  const inviteUser = (target: ManagedUser): Promise<void> =>
    guard(async () => {
      await api.inviteUser(target.id);
      setNotice({ text: `Einladung an ${target.email} gesendet.` });
    });

  return (
        <section>
          <p className="hint">Nur hier eingetragene Adressen können sich per E-Mail-Code anmelden.</p>
          <ul className="user-list">
            {users.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.email}</strong>
                  <span>
                    {item.role === "admin" ? "Administrator" : "Benutzer"}
                    {item.last_login ? ` · zuletzt ${new Date(item.last_login).toLocaleDateString("de-DE")}` : " · noch nie angemeldet"}
                  </span>
                  {item.second_factor === "totp" ? <span className="flag">Authenticator-App</span> : null}
                  {!item.has_password ? <span className="flag">Passwort noch nicht festgelegt</span> : null}
                  {item.locked_until ? (
                    <span className="flag bad">
                      Gesperrt bis {new Date(item.locked_until).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  ) : null}
                </div>
                <div className="row-actions">
                  {item.locked_until ? (
                    <button type="button" className="text-button" onClick={() => void unlockUser(item)}>
                      Entsperren
                    </button>
                  ) : null}
                  {item.id !== user.id && item.second_factor === "totp" ? (
                    <button type="button" className="text-button" onClick={() => void resetFactor(item)}>
                      App zurücksetzen
                    </button>
                  ) : null}
                  {item.id === user.id ? null : item.has_password ? (
                    <button type="button" className="text-button" onClick={() => void resetUser(item)}>
                      Passwort zurücksetzen
                    </button>
                  ) : (
                    <button type="button" className="text-button" onClick={() => void inviteUser(item)}>
                      Einladung senden
                    </button>
                  )}
                </div>
                {item.id !== user.id ? (
                  <div className="row-actions">
                    <button type="button" className="text-button" onClick={() => void toggleRole(item)}>
                      {item.role === "admin" ? "Zum Benutzer" : "Zum Admin"}
                    </button>
                    <button type="button" className="text-button danger" onClick={() => void removeUser(item)}>
                      Entfernen
                    </button>
                  </div>
                ) : (
                  <span className="hint">du</span>
                )}
              </li>
            ))}
          </ul>
          <form
            className="add-user"
            onSubmit={(event) => {
              event.preventDefault();
              void addUser();
            }}
          >
            <input
              type="email"
              value={newEmail}
              placeholder="name@beispiel.de"
              aria-label="Neue E-Mail-Adresse"
              maxLength={254}
              onChange={(event) => setNewEmail(event.target.value)}
            />
            <label className="inline-check">
              <input type="checkbox" checked={newAdmin} onChange={(event) => setNewAdmin(event.target.checked)} />
              <span>Admin</span>
            </label>
            <button type="submit" className="primary" disabled={!newEmail.trim()}>
              Hinzufügen
            </button>
          </form>
          {userError ? <p className="over">{userError}</p> : null}
          {notice ? (
            <div className="banner" role="status">
              <p>{notice.text}</p>
              {notice.link ? (
                <div className="link-box">
                  <input readOnly value={notice.link} aria-label="Zurücksetzen-Link" onFocus={(event) => event.target.select()} />
                  <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(notice.link as string)}>
                    Kopieren
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
  );
};
