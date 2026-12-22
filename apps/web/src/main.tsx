import { RegistryProvider } from "@effect/atom-react";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { useCallback, useEffect, useState } from "react";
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
import { Button } from "./ui/index.ts";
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

const homeHref = destinations.find((destination) => destination.id === "tasks")!.href;

function App() {
  const [path, setPath] = useState(() => location.pathname);
  const navigate = useCallback((href: string, replace = false) => {
    if (replace) history.replaceState(null, "", href);
    else if (location.pathname !== href) history.pushState(null, "", href);
    setPath(location.pathname);
  }, []);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  const accessRoute = useCallback(
    (next: AccessRoute) => {
      const canonical = next === "setup" ? "/setup" : "/login";
      if (path !== canonical || location.search || location.hash) navigate(canonical, true);
    },
    [navigate, path],
  );
  return (
    <AccessScreen
      entry={path.replace(/\/$/, "") === "/setup" ? "setup" : "login"}
      client={client}
      onRouteChange={accessRoute}
      renderSignedIn={({ displayName, signOut }) => (
        <SignedIn displayName={displayName} path={path} navigate={navigate} onSignOut={signOut} />
      )}
    />
  );
}

function SignedIn({
  displayName,
  path,
  navigate,
  onSignOut,
}: {
  readonly displayName: string;
  readonly path: string;
  readonly navigate: (href: string, replace?: boolean) => void;
  readonly onSignOut: () => void;
}) {
  const { t } = useI18n();
  const { appearance } = useAppearance();
  const normalizedPath = path.replace(/\/$/, "");
  const accessEntry =
    normalizedPath === "" || normalizedPath === "/login" || normalizedPath === "/setup";
  useEffect(() => {
    if (accessEntry) navigate(homeHref, true);
  }, [accessEntry, navigate]);

  const items: Destination[] = destinations.map((destination) => ({
    ...destination,
    group: t(destination.group),
    label: t(destination.label),
  }));
  const active = items.find(
    (destination) => destination.href === (accessEntry ? homeHref : normalizedPath),
  );

  if (!active) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="flex flex-col items-center space-y-2 text-center">
          <h1 className="text-2xl font-semibold">{t("Page not found.")}</h1>
          <p className="text-muted-foreground">
            {t("The page you are looking for could not be found.")}
          </p>
          <Button asChild variant="outline">
            <a
              href={homeHref}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                navigate(homeHref, true);
              }}
            >
              {t("Go back home")}
            </a>
          </Button>
        </div>
      </main>
    );
  }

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
      onNavigate={(destination) => navigate(destination.href)}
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
