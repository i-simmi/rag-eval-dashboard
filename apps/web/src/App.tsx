import { useState } from "react";
import { Compare } from "./pages/Compare.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { RunDetail } from "./pages/RunDetail.tsx";
import { StartRun } from "./pages/StartRun.tsx";
import { useRoute } from "./lib/route.ts";

type Theme = "system" | "light" | "dark";
const THEME_KEY = "rag-eval-theme";

/** The viewer's theme choice. Stored only in this browser; "system" follows the OS. */
function readTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

function applyTheme(theme: Theme): void {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private browsing can refuse storage; the choice then lasts for this page only.
  }
}

export function App() {
  const route = useRoute();
  const [theme, setTheme] = useState<Theme>(readTheme);

  function cycleTheme() {
    const next: Theme = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
    applyTheme(next);
    setTheme(next);
  }

  return (
    <>
      <header className="top">
        <strong>RAG Eval Dashboard</strong>
        <nav aria-label="Main">
          <a href="#/">Runs</a>
          <a href="#/compare">Compare</a>
          <a href="#/start">Start a run</a>
        </nav>
        <button type="button" className="theme" onClick={cycleTheme}>
          Theme: {theme}
        </button>
      </header>
      <main>
        {route.name === "dashboard" && <Dashboard />}
        {route.name === "run" && <RunDetail key={route.id} id={route.id} />}
        {route.name === "compare" && <Compare key={`${route.a}|${route.b}`} a={route.a} b={route.b} />}
        {route.name === "start" && <StartRun />}
        {route.name === "missing" && <p>Page not found. <a href="#/">Back to the runs.</a></p>}
      </main>
    </>
  );
}
