import { useEffect, useState } from "react";

export type Route =
  | { name: "dashboard" }
  | { name: "run"; id: string }
  | { name: "compare"; a: string | null; b: string | null }
  | { name: "start" }
  | { name: "missing" };

/** Parses a hash such as "#/runs/abc?x" into a route. Unknown hashes go to "missing". */
export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return { name: "dashboard" };
  if (parts[0] === "runs" && parts[1]) return { name: "run", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "compare") {
    const params = new URLSearchParams(query);
    return { name: "compare", a: params.get("a"), b: params.get("b") };
  }
  if (parts[0] === "start") return { name: "start" };
  return { name: "missing" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
