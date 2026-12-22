import { RegistryProvider } from "@effect/atom-react";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AccessApi } from "@smartex/domain";
import { LayersIcon } from "lucide-react";
import {
  AccessScreen,
  ProvisionalNotice,
  type AccessClient,
  type AccessRoute,
} from "./access/index.ts";
import { bootstrapLocale, useI18n } from "./i18n/index.ts";
import { bootstrapAppearance, PreferenceFields, useAppearance } from "./preferences/index.ts";
import { destinations, Shell, type Destination } from "./shell/index.ts";
import "./ui/styles/theme.css";
import "./preferences/styles.css";

// Both run before the first render. `index.html` already painted these values
// from storage; this pass validates them and repairs an unreadable store.
bootstrapAppearance();
bootstrapLocale();

/**
 * The generated `AccessApi` client, adapted to the screen's client shape.
 * Requests stay same-origin so the server-managed session cookie travels with
 * them; nothing is kept in browser storage.
 */
const client: AccessClient = await Effect.runPromise(
  HttpApiClient.make(AccessApi, { baseUrl: window.location.origin }).pipe(
    Effect.map((api): AccessClient => ({
      status: () => api.access.status(),
      setup: (request) => api.access.setup({ payload: request.payload }),
      login: (request) => api.access.login({ payload: request.payload }),
      logout: () => api.access.logout(),
    })),
    Effect.provide(FetchHttpClient.layer),
  ),
);

/** `/setup` is the only distinct entry URL; everything else starts at sign-in. */
const entry: AccessRoute = location.pathname === "/setup" ? "setup" : "login";

function App() {
  const [route, setRoute] = useState<AccessRoute>(entry);
  return (
    <AccessScreen
      entry={route}
      client={client}
      onRouteChange={(next) => {
        const path = next === "setup" ? "/setup" : "/login";
        if (location.pathname !== path) history.replaceState(null, "", path + location.search);
        setRoute(next);
      }}
      renderSignedIn={({ displayName, signOut }) => (
        <SignedIn
          displayName={displayName}
          onSignOut={() => {
            // Sign-out returns to the sign-in URL, so a later Back cannot land
            // on a destination while the shell is closed.
            history.replaceState(null, "", "/login");
            signOut();
          }}
        />
      )}
    />
  );
}

function SignedIn({
  displayName,
  onSignOut,
}: {
  readonly displayName: string;
  readonly onSignOut: () => void;
}) {
  const { t } = useI18n();
  const { appearance } = useAppearance();
  const [href, setHref] = useState(() => window.location.href);

  // A signed-in visitor belongs at `/`; `/login` and `/setup` only host access.
  useEffect(() => {
    if (location.pathname === "/") return;
    history.replaceState(null, "", `/${location.search}`);
    setHref(window.location.href);
  }, []);

  useEffect(() => {
    const update = () => setHref(window.location.href);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  const items: Destination[] = destinations.map((destination) => ({
    ...destination,
    group: t(destination.group),
    label: t(destination.label),
  }));
  const requested = new URL(href).searchParams.get("destination");
  const active = items.find((destination) => destination.id === requested) ?? items[0]!;

  return (
    <Shell
      brand={{ name: "SmartEx", mark: <span className="text-lg leading-none">✳</span> }}
      context={{
        label: t("All companies"),
        detail: t("Every target in view"),
        icon: <LayersIcon />,
      }}
      account={{ name: displayName, detail: t("Owner") }}
      destinations={items}
      activeHref={active.href}
      onNavigate={(destination) => {
        history.pushState(null, "", destination.href);
        setHref(window.location.href);
      }}
      onSignOut={onSignOut}
      preferences={<PreferenceFields />}
      collapseMode={appearance.sidebarCollapsible}
      sidebarVariant={appearance.sidebarVariant}
      contentLayout={appearance.contentLayout}
      navbarStyle={appearance.navbarStyle}
    >
      <DestinationFixture destination={active} />
    </Shell>
  );
}

/** Every destination is an inert, labeled fixture in M1. */
function DestinationFixture({ destination }: { readonly destination: Destination }) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">
          {destination.id === "logs" ? t("System logs") : destination.label}
        </h1>
        <p className="text-sm text-muted-foreground">{t("Empty destination fixture")}</p>
      </header>
      <div
        data-slot="destination-fixture"
        className="grid min-h-96 place-items-center rounded-xl border bg-muted/20 p-6 text-center"
      >
        <div className="max-w-sm space-y-1.5">
          <p className="text-sm font-medium">{t("Not implemented")}</p>
          <p className="text-sm text-muted-foreground">
            {t("No product content in M1. This page only checks navigation and layout.")}
          </p>
        </div>
      </div>
      <ProvisionalNotice />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <RegistryProvider>
    <App />
  </RegistryProvider>,
);
