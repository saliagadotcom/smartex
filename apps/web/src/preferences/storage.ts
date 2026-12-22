/** A named string store. Cookies and localStorage both fit this shape. */
export interface StringStore {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
}

export const SEVEN_DAYS_SECONDS = 60 * 60 * 24 * 7;

/** Reads one value from a `document.cookie` string. */
export function parseCookie(header: string, name: string): string | null {
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** A browser cookie that expires after seven days, as the reference does. */
export function cookieString(
  name: string,
  value: string,
  maxAgeSeconds = SEVEN_DAYS_SECONDS,
): string {
  return `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax`;
}

/** Appearance lives in browser cookies so it can be read before the first paint. */
export const browserCookies: StringStore = {
  read(key) {
    if (typeof document === "undefined") return null;
    return parseCookie(document.cookie, key);
  },
  write(key, value) {
    if (typeof document === "undefined") return;
    document.cookie = cookieString(key, value);
  },
  remove(key) {
    if (typeof document === "undefined") return;
    document.cookie = cookieString(key, "", 0);
  },
};
