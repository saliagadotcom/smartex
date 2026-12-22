// Mounted by Playwright only. No account data, submission or network requests.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Effect } from "effect";
import {
  AccessUnavailable,
  LoginRequiresSetup,
  SetupProofRejected,
  SignInRejected,
} from "@smartex/domain";
import { Button } from "../ui/index.ts";
import { AccessScreen, type AccessClient, type AccessRoute } from "./index.ts";
import { ProvisionalNotice } from "./notice.tsx";
import "../ui/styles/theme.css";

const scenes = [
  "setup",
  "setup-rejected",
  "login",
  "login-rejected",
  "login-requires-setup",
  "login-offline",
  "offline",
  "signed-in",
] as const;

type Scene = (typeof scenes)[number];

const scene: Scene = scenes.find((name) => `#${name}` === location.hash) ?? "setup";

const signedIn = { _tag: "SignedIn", displayName: "SmartEx" } as const;
const setupRequired = { _tag: "SetupRequired" } as const;
const signedOut = { _tag: "SignedOut" } as const;

/** Scripted outcomes for each capture; nothing leaves the page. */
function scripted(state: Scene): AccessClient {
  return {
    status: () => {
      if (state === "offline" || state === "login-offline")
        return Effect.fail(new AccessUnavailable());
      if (state === "setup" || state === "setup-rejected") return Effect.succeed(setupRequired);
      return Effect.succeed(state === "signed-in" ? signedIn : signedOut);
    },
    setup: () =>
      state === "setup-rejected" ? Effect.fail(new SetupProofRejected()) : Effect.succeed(signedIn),
    login: () => {
      if (state === "login-rejected") return Effect.fail(new SignInRejected());
      if (state === "login-requires-setup") return Effect.fail(new LoginRequiresSetup());
      return Effect.succeed(signedIn);
    },
    logout: () => Effect.void,
  };
}

const client = scripted(scene);
const initialRoute: AccessRoute = scene.startsWith("login") ? "login" : "setup";

function Preview() {
  const [route, setRoute] = useState<AccessRoute>(initialRoute);
  return (
    <AccessScreen
      entry={route}
      client={client}
      onRouteChange={setRoute}
      renderSignedIn={({ displayName, signOut }) => (
        <main className="grid min-h-dvh place-items-center bg-background p-8 text-foreground">
          <section className="w-full max-w-md space-y-4 rounded-xl border p-6">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Signed-in render slot
            </p>
            <h1 className="text-xl font-medium">Signed in as {displayName}</h1>
            <p className="text-sm text-muted-foreground">
              The shell track renders here. This preview stops at the slot.
            </p>
            <Button variant="outline" onClick={signOut}>
              Sign out
            </Button>
            <ProvisionalNotice />
          </section>
        </main>
      )}
    />
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
