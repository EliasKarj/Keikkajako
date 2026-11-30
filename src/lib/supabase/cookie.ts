export type Role = "supervisor" | "cleaner";

/**
 * Each role has its own session cookie. In a real product one person has one role, but in the demo
 * the reviewer opens the supervisor and the cleaner side by side in two tabs of the same browser.
 * With one shared cookie the last login would win in both tabs.
 */
export const AUTH_COOKIE: Record<Role, string> = {
  supervisor: "kj-auth-supervisor",
  cleaner: "kj-auth-cleaner",
};

/** Which session the proxy keeps fresh on a path. Moving visits is the supervisor's job. */
export const roleForPath = (path: string): Role =>
  path.startsWith("/api/visits/move")
    ? "supervisor"
    : path.startsWith("/siivooja") || path.startsWith("/api/visits")
      ? "cleaner"
      : "supervisor";
