/** Static Pages builds prerender dynamic routes under a placeholder
 *  segment and rewrite real URLs to that shell. Client components
 *  therefore read the real segment from the browser URL first and
 *  fall back to Next's route params during prerendering. */
export const PAGES_PLACEHOLDER_SEGMENT = "__pages__";

export function pathSegmentAfter(prefix: string): string {
  if (typeof window === "undefined") return "";
  const parts = window.location.pathname.split("/").filter(Boolean);
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const idx = parts.indexOf(cleanPrefix);
  if (idx < 0 || idx + 1 >= parts.length) return "";
  const seg = decodeURIComponent(parts[idx + 1] || "");
  return seg === PAGES_PLACEHOLDER_SEGMENT ? "" : seg;
}

export function routeSegment(prefix: string, param: string | string[] | undefined): string {
  const fromPath = pathSegmentAfter(prefix);
  if (fromPath) return fromPath;
  const fromParam = typeof param === "string" ? param : "";
  return fromParam === PAGES_PLACEHOLDER_SEGMENT ? "" : fromParam;
}
