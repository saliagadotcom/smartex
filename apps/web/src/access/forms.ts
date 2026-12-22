import type { LoginRequest, SetupRequest } from "@smartex/domain";
import type { AccessEvent } from "./state.ts";

/** The shared contract's minimum password length. */
export const passwordLength = 12;

export type SetupDraft = {
  readonly token: string;
  readonly password: string;
  readonly confirmation: string;
};

export type LoginDraft = {
  readonly password: string;
  readonly termsAccepted: boolean;
};

/** Inline setup messages: local rules first, then outcomes from the service. */
export type SetupProblem = "token" | "length" | "confirmation" | "proof" | "input" | "unavailable";

/** Inline sign-in messages. None of them names an account. */
export type LoginProblem = "rejected" | "unavailable" | "failed";

export const setupReady = (draft: SetupDraft) =>
  draft.token.trim() !== "" && draft.password !== "" && draft.confirmation !== "";

/** Submission stays disabled while a field is empty or a request is saving. */
export const setupSubmittable = (draft: SetupDraft, saving: boolean) =>
  !saving && setupReady(draft);

/**
 * The reference rules, in field order. The token is trimmed; the password is
 * not, on either side of the contract.
 */
export const setupProblem = (draft: SetupDraft): SetupProblem | undefined => {
  if (draft.token.trim() === "") return "token";
  if (draft.password.length < passwordLength) return "length";
  if (draft.password !== draft.confirmation) return "confirmation";
  return undefined;
};

export const setupPayload = (draft: SetupDraft): SetupRequest => ({
  token: draft.token.trim(),
  password: draft.password,
});

export const loginReady = (draft: LoginDraft) => draft.password !== "" && draft.termsAccepted;

/** The request body, or nothing while the password or agreement is missing. */
export const loginPayload = (draft: LoginDraft): LoginRequest | undefined =>
  loginReady(draft) ? { password: draft.password, termsAccepted: true } : undefined;

export const loginSubmittable = (draft: LoginDraft, saving: boolean) =>
  !saving && loginReady(draft);

/** The end of the terms text, with 1px for fractional layout. Fits means reached. */
export const termsEndReached = (metrics: {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
}) => metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop <= 1;

export const setupFailure = (event: AccessEvent): SetupProblem | undefined => {
  switch (event._tag) {
    case "SetupRejected":
      return event.reason;
    case "SetupUnavailable":
      return "unavailable";
    default:
      return undefined;
  }
};

export const loginFailure = (event: AccessEvent): LoginProblem | undefined => {
  switch (event._tag) {
    case "LoginRejected":
      return "rejected";
    case "LoginUnavailable":
      return "unavailable";
    case "LoginFailed":
      return "failed";
    default:
      return undefined;
  }
};
