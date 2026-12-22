// Shell state that belongs to the browser. The desktop collapse choice follows
// the reference cookie and expires after seven days; closed groups are a local
// list so a reload restores them without touching the server.

const SIDEBAR_COOKIE = "sidebar_state";
const GROUPS_KEY = "shell_closed_groups";
const MAX_AGE = 60 * 60 * 24 * 7;

export function readSidebarOpen() {
  return readCookie(SIDEBAR_COOKIE) !== "false";
}

export function writeSidebarOpen(open: boolean) {
  writeCookie(SIDEBAR_COOKIE, String(open));
}

export function readClosedGroups() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function writeClosedGroups(ids: string[]) {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify(ids));
  } catch {
    // A blocked write only loses the folded groups.
  }
}

function readCookie(name: string) {
  const prefix = `${name}=`;
  try {
    return document.cookie
      .split("; ")
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length);
  } catch {
    return undefined;
  }
}

function writeCookie(name: string, value: string) {
  try {
    document.cookie = `${name}=${value}; path=/; max-age=${MAX_AGE}; samesite=lax`;
  } catch {
    // A blocked write only loses the preference.
  }
}
