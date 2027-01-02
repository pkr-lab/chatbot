import type { PcStatus } from "../types";
import { Logo } from "./Logo";

interface PcGateProps {
  status: PcStatus | null;
  onWake: () => void;
  onLogout: () => void;
}

export const PcGate = ({ status, onWake, onLogout }: PcGateProps) => {
  const starting = status?.state === "starting";
  return (
    <main className="login pc-gate">
      <div className="form-like">
        <Logo height={72} />
        <h1>{status === null ? "Einen Moment …" : starting ? "Der PC startet" : "Der PC ist aus"}</h1>
        <p role="status">
          {status === null
            ? "Plaudi prüft, ob der PC läuft."
            : starting
              ? "Das Wecken und Laden des Modells kann einige Minuten dauern."
              : "Schalte ihn ein, um mit Plaudi zu schreiben. Nach 5 Minuten ohne Tippen geht er wieder aus."}
        </p>
        {status?.error ? (
          <div className="banner error" role="alert">
            <p>{status.error}</p>
          </div>
        ) : null}
        {status !== null ? (
          <button type="button" className="primary" onClick={onWake} disabled={starting} autoFocus>
            {starting ? "Wird gestartet …" : "PC einschalten"}
          </button>
        ) : null}
        <button type="button" className="text-button" onClick={onLogout}>
          Abmelden
        </button>
      </div>
    </main>
  );
};
