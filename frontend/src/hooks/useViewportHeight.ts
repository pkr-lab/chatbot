import { useEffect } from "react";

export const useViewportHeight = (): void => {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    const update = (): void => {
      if (viewport.scale > 1.01) return;
      root.style.setProperty("--app-height", `${Math.round(viewport.height)}px`);
      window.scrollTo(0, 0);
    };
    update();
    viewport.addEventListener("resize", update);
    return () => {
      viewport.removeEventListener("resize", update);
      root.style.removeProperty("--app-height");
    };
  }, []);
};
