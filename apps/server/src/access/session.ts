import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** The browser cookie name. The value is the only secret the client holds. */
export const sessionCookieName = "smartex_session";

/** Twelve hours. The database enforces the same lifetime through `expires_at`. */
export const sessionLifetimeSeconds = 12 * 60 * 60;

/** 32 random bytes as base64url: 43 URL-safe characters, no padding. */
export const sessionToken = () => randomBytes(32).toString("base64url");

/** Only this digest is stored, so a database read cannot be replayed as a cookie. */
export const digestOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** Compares secrets in constant time without leaking their lengths. */
export const sameSecret = (left: string, right: string) =>
  timingSafeEqual(
    createHash("sha256").update(left).digest(),
    createHash("sha256").update(right).digest(),
  );
