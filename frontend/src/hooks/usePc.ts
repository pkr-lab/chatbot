import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { PcStatus } from "../types";

const IDLE_POLL_MS = 15000;
const STARTING_POLL_MS = 3000;
const TYPING_INTERVAL_MS = 20000;

export interface Pc {
  status: PcStatus | null;
  wake: () => void;
  typing: () => void;
}

export const usePc = (): Pc => {
  const [status, setStatus] = useState<PcStatus | null>(null);
  const lastTyping = useRef(0);
  const starting = status?.state === "starting";

  const refresh = useCallback(() => {
    api.pcStatus().then(setStatus, () => undefined);
  }, []);

  useEffect(() => {
    const check = (): void => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, starting ? STARTING_POLL_MS : IDLE_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, [refresh, starting]);

  const wake = useCallback(() => {
    setStatus({ state: "starting", error: null });
    api.pcWake().then(setStatus, (failure: unknown) =>
      setStatus({ state: "off", error: failure instanceof Error ? failure.message : "Der PC konnte nicht gestartet werden." }),
    );
  }, []);

  const typing = useCallback(() => {
    const now = Date.now();
    if (now - lastTyping.current < TYPING_INTERVAL_MS) return;
    lastTyping.current = now;
    api.pcTyping().catch(() => undefined);
  }, []);

  return { status, wake, typing };
};
