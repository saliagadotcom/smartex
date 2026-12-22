import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { Effect } from "effect";
import { accessCopy } from "../i18n/access.ts";
import { useI18n } from "../i18n/index.ts";
import { Button, FieldError, FirstRunFrame, Spinner } from "../ui/index.ts";
import type { AccessClient } from "./client.ts";
import { endSession, readStatus } from "./commands.ts";
import { LoginForm } from "./login.tsx";
import { ProvisionalNotice } from "./notice.tsx";
import { initial, routeFor, update, type AccessRoute } from "./state.ts";
import { SetupForm } from "./setup.tsx";

/** What the signed-in render slot receives from the access screen. */
export type AccessSession = {
  readonly displayName: string;
  /**
   * Clears private view state and returns to sign-in. Call it on sign-out and
   * on expired access; a failed server call keeps the local exit distinct.
   */
  readonly signOut: () => void;
};

export type AccessScreenProps = {
  /** The entry URL the integrator read. The screen reports routes, it never changes them. */
  entry: AccessRoute;
  /** A stable typed client. A new object restarts the access check. */
  client: AccessClient;
  /** The application shell, supplied by the integrator. */
  renderSignedIn: (session: AccessSession) => ReactNode;
  /** Receives the route a resolved access state requires. */
  onRouteChange?: (route: AccessRoute) => void;
};

/**
 * Setup, sign-in and outage screens for the first-run flow.
 *
 * The screen reads access state once per entry and after a retry. It keeps no
 * credentials beyond the mounted form and reports a signed-in session through
 * the render slot instead of importing the shell.
 */
export function AccessScreen({ entry, client, renderSignedIn, onRouteChange }: AccessScreenProps) {
  const [model, dispatch] = useReducer(update, initial);
  const [check, setCheck] = useState(0);
  const request = useRef(0);

  const nextRequest = useCallback(() => {
    request.current += 1;
    return request.current;
  }, []);

  useEffect(() => {
    let live = true;
    const current = nextRequest();
    dispatch({ _tag: "Checking", request: current });
    void Effect.runPromise(readStatus(client, current)).then((event) => {
      if (live) dispatch(event);
    });
    return () => {
      live = false;
    };
  }, [client, check, nextRequest]);

  const route = routeFor(model.view);
  useEffect(() => {
    // Report resolved access even when the form kind already matches: a nested
    // signed-out URL (including Back) still needs the canonical login URL.
    if (route !== undefined) onRouteChange?.(route);
  }, [route, onRouteChange]);

  if (model.view._tag === "SignedIn") {
    return (
      <>
        {renderSignedIn({
          displayName: model.view.displayName,
          signOut: () => {
            const current = nextRequest();
            dispatch({ _tag: "AttemptStarted", request: current });
            void Effect.runPromise(endSession(client, current)).then(dispatch);
          },
        })}
      </>
    );
  }

  if (model.view._tag === "Checking") return <CheckingView />;
  if (model.view._tag === "Unavailable" && entry === "setup")
    return <OutageView onRetry={() => setCheck((value) => value + 1)} />;
  if (model.view._tag === "Setup")
    return <SetupForm client={client} nextRequest={nextRequest} onEvent={dispatch} />;

  return (
    <LoginForm
      client={client}
      nextRequest={nextRequest}
      onEvent={dispatch}
      connectionFailed={model.view._tag === "Unavailable"}
      notice={model.view._tag === "SignIn" ? model.view.notice : undefined}
      onRetry={() => setCheck((value) => value + 1)}
    />
  );
}

function CheckingView() {
  const { t } = useI18n();
  return (
    <FirstRunFrame title={t("Checking access")} description={t(accessCopy.checking)}>
      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Spinner label={t("Checking installation state")} />
        <span>{t("Checking installation state")}…</span>
      </div>
      <ProvisionalNotice />
    </FirstRunFrame>
  );
}

function OutageView({ onRetry }: { readonly onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <FirstRunFrame
      title={t("Cannot confirm initialization state")}
      description={t(accessCopy.outage)}
    >
      <div className="grid gap-4">
        <FieldError className="text-center">{t("Service unavailable")}</FieldError>
        <Button onClick={onRetry}>{t("Retry")}</Button>
        <ProvisionalNotice />
      </div>
    </FirstRunFrame>
  );
}
