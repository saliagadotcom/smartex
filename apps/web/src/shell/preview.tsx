// Mounted by Playwright only. Inert fixture content and navigation: no account
// data, submissions, security operations or network requests. `#disabled` and
// `#offcanvas` select the negative-control variants; navigating clears them.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LayersIcon } from "lucide-react";
import { Input, Label } from "../ui/index.ts";
import { destinations as routes } from "./destinations.tsx";
import { Shell, type Destination } from "./index.ts";
import "../ui/styles/theme.css";

// Isolated M1 shell cases retain their query-based fixture navigation. Product
// paths live only in the shared table, not in this stand-alone preview.
const destinations = routes.map((route) => ({ ...route, href: `?destination=${route.id}` }));

function Preview() {
  const [url, setUrl] = useState(() => new URL(location.href));
  const [signedOut, setSignedOut] = useState(false);
  const variant = url.hash.slice(1);

  useEffect(() => {
    const update = () => setUrl(new URL(location.href));
    window.addEventListener("popstate", update);
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("hashchange", update);
    };
  }, []);

  const activeId = url.searchParams.get("destination") ?? "dashboard";
  const active =
    destinations.find((destination) => destination.id === activeId) ?? destinations[0]!;
  const items =
    variant === "disabled"
      ? destinations.map((destination) =>
          destination.id === "asset-intercept" ? { ...destination, disabled: true } : destination,
        )
      : destinations;

  function navigate(destination: Destination) {
    history.pushState(null, "", destination.href);
    setUrl(new URL(location.href));
  }

  return (
    <Shell
      brand={{ name: "SmartEx", mark: <span className="text-lg leading-none">✳</span> }}
      context={{ label: "All engagements", detail: "Every target in view", icon: <LayersIcon /> }}
      account={{ name: "Demo user", detail: "demo@example.test" }}
      destinations={items}
      activeHref={`?destination=${active.id}`}
      onNavigate={navigate}
      onSignOut={() => setSignedOut(true)}
      preferences={<PreferencesFixture />}
      collapseMode={variant === "offcanvas" ? "offcanvas" : "icon"}
    >
      <Fixture destination={active} signedOut={signedOut} />
    </Shell>
  );
}

function Fixture({ destination, signedOut }: { destination: Destination; signedOut: boolean }) {
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{destination.label}</h1>
        <p className="text-sm text-muted-foreground">
          Shell layout fixture. No destination is implemented; this page is inert.
        </p>
      </header>
      {signedOut && (
        <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">
          Sign-out requested. M1.4 performs the sign-out; this fixture only reports the callback.
        </p>
      )}
      <div className="flex h-96 items-center justify-center rounded-lg border text-sm text-muted-foreground">
        Empty content fixture
      </div>
      <div className="max-w-sm space-y-1.5">
        <Label htmlFor="shortcut-control">Shortcut negative control</Label>
        <Input
          id="shortcut-control"
          placeholder="Focus here, then press the shell shortcuts"
          autoComplete="off"
        />
      </div>
    </div>
  );
}

function PreferencesFixture() {
  return (
    <div className="space-y-3 p-3">
      <div className="space-y-0.5">
        <h2 className="text-sm font-medium">Preferences</h2>
        <p className="text-xs text-muted-foreground">
          Appearance controls arrive from the preferences track and are not implemented in M1.5.
        </p>
      </div>
      <p className="rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
        Fixture slot · Language English · Theme Light
      </p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
