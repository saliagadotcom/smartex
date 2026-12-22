import type { AccessStatus } from "@smartex/domain";

/**
 * The access screen's state machine.
 *
 * Every request and every reply carries the `request` number that started it.
 * `update` drops a reply older than the newest request, so a slow status read
 * cannot replace a later sign-in, sign-out or retry.
 */

/** The entry URL the integrator read. The screen never changes the URL itself. */
export type AccessRoute = "setup" | "login";

/** Why the sign-in screen is showing after private state was cleared. */
export type SignInNotice = "signedOut" | "localExit";

/** What the screen can show. Only a confirmed read ever reaches `Setup`. */
export type AccessView =
  | { readonly _tag: "Checking" }
  | { readonly _tag: "Unavailable" }
  | { readonly _tag: "Setup" }
  | { readonly _tag: "SignIn"; readonly notice?: SignInNotice }
  | { readonly _tag: "SignedIn"; readonly displayName: string };

export type AccessModel = {
  /** The newest request. Anything older is stale. */
  readonly request: number;
  readonly view: AccessView;
};

export type AccessEvent =
  /** A status read started; the setup form stays hidden until it settles. */
  | { readonly _tag: "Checking"; readonly request: number }
  /** A sign-in, setup or sign-out attempt started without changing the view. */
  | { readonly _tag: "AttemptStarted"; readonly request: number }
  | { readonly _tag: "StatusRead"; readonly request: number; readonly status: AccessStatus }
  | { readonly _tag: "StatusFailed"; readonly request: number }
  | { readonly _tag: "SetupSucceeded"; readonly request: number; readonly displayName: string }
  | { readonly _tag: "SetupRejected"; readonly request: number; readonly reason: "proof" | "input" }
  | { readonly _tag: "SetupUnavailable"; readonly request: number }
  | { readonly _tag: "LoginSucceeded"; readonly request: number; readonly displayName: string }
  | { readonly _tag: "LoginRejected"; readonly request: number }
  | { readonly _tag: "LoginNeedsSetup"; readonly request: number }
  | { readonly _tag: "LoginUnavailable"; readonly request: number }
  | { readonly _tag: "LoginFailed"; readonly request: number }
  | { readonly _tag: "SignedOut"; readonly request: number; readonly confirmed: boolean };

export const initial: AccessModel = { request: 0, view: { _tag: "Checking" } };

const viewOf = (status: AccessStatus): AccessView => {
  switch (status._tag) {
    case "SetupRequired":
      return { _tag: "Setup" };
    case "SignedOut":
      return { _tag: "SignIn" };
    case "SignedIn":
      return { _tag: "SignedIn", displayName: status.displayName };
  }
};

export const update = (model: AccessModel, event: AccessEvent): AccessModel => {
  if (event.request < model.request) return model;
  switch (event._tag) {
    case "Checking":
      return { request: event.request, view: { _tag: "Checking" } };
    case "AttemptStarted":
      return { request: event.request, view: model.view };
    case "StatusRead":
      return { request: event.request, view: viewOf(event.status) };
    case "StatusFailed":
      return { request: event.request, view: { _tag: "Unavailable" } };
    case "SetupSucceeded":
    case "LoginSucceeded":
      return {
        request: event.request,
        view: { _tag: "SignedIn", displayName: event.displayName },
      };
    case "LoginNeedsSetup":
      return { request: event.request, view: { _tag: "Setup" } };
    case "SignedOut":
      return {
        request: event.request,
        view: { _tag: "SignIn", notice: event.confirmed ? "signedOut" : "localExit" },
      };
    case "SetupRejected":
    case "SetupUnavailable":
    case "LoginRejected":
    case "LoginUnavailable":
    case "LoginFailed":
      // The form owns these outcomes and stays mounted with an inline error.
      return model;
  }
};

/** The route a resolved view needs, when it differs from the entry URL. */
export const routeFor = (view: AccessView): AccessRoute | undefined => {
  switch (view._tag) {
    case "Setup":
      return "setup";
    case "SignIn":
      return "login";
    default:
      return undefined;
  }
};
