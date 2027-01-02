import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { prefetchBootstrap } from "./api";
import { App } from "./App";
import { preloadMarkdown } from "./components/LazyMarkdown";
import "./styles.css";

if (!window.location.pathname.startsWith("/reset")) prefetchBootstrap();

const root = document.getElementById("root");

if (root) {
  window.addEventListener("vite:preloadError", (event) => {
  if (Date.now() - Number(sessionStorage.getItem("reloadedAt")) < 10000) return;
  event.preventDefault();
  sessionStorage.setItem("reloadedAt", String(Date.now()));
  window.location.reload();
});

createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

const idle = (window as unknown as { requestIdleCallback?: (callback: () => void) => number }).requestIdleCallback;
(idle ? idle.bind(window) : (callback: () => void) => window.setTimeout(callback, 400))(preloadMarkdown);
