// Mounted by Playwright only. Inert fixture content and navigation: no account
// data, submissions, security operations or network requests. `#disabled` and
// `#offcanvas` select the negative-control variants; navigating clears them.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ActivityIcon,
  BanIcon,
  BellRingIcon,
  BotIcon,
  BrainIcon,
  BugIcon,
  ClipboardListIcon,
  FolderOpenIcon,
  FolderSyncIcon,
  GlobeIcon,
  LayersIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  NetworkIcon,
  PlugIcon,
  RadioIcon,
  ScrollTextIcon,
  SendIcon,
  Settings2Icon,
  ShieldAlertIcon,
  SparklesIcon,
  TargetIcon,
  TerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { Input, Label } from "../ui/index.ts";
import { Shell, type Destination } from "./index.ts";
import "../ui/styles/theme.css";

// The reference navigation hierarchy, as inert fixture destinations.
const destinations: Destination[] = [
  {
    id: "dashboard",
    group: "Overview",
    label: "Dashboard",
    href: "?destination=dashboard",
    icon: <LayoutDashboardIcon />,
  },
  {
    id: "chat",
    group: "Overview",
    label: "Chat",
    href: "?destination=chat",
    icon: <MessageSquareIcon />,
  },
  {
    id: "tasks",
    group: "Engagements",
    label: "Tasks",
    href: "?destination=tasks",
    icon: <TargetIcon />,
  },
  {
    id: "findings",
    group: "Engagements",
    label: "Findings",
    href: "?destination=findings",
    icon: <BugIcon />,
  },
  {
    id: "assets",
    group: "Engagements",
    label: "Assets",
    href: "?destination=assets",
    icon: <NetworkIcon />,
  },
  {
    id: "sync",
    group: "Engagements",
    label: "Asset Sync",
    href: "?destination=sync",
    icon: <FolderSyncIcon />,
  },
  {
    id: "workspace",
    group: "Engagements",
    label: "Workspace",
    href: "?destination=workspace",
    icon: <FolderOpenIcon />,
  },
  {
    id: "traffic",
    group: "Evidence",
    label: "Traffic",
    href: "?destination=traffic",
    icon: <ActivityIcon />,
  },
  {
    id: "browser",
    group: "Evidence",
    label: "Browser",
    href: "?destination=browser",
    icon: <GlobeIcon />,
  },
  {
    id: "commands",
    group: "Evidence",
    label: "Tool Execution",
    href: "?destination=commands",
    icon: <TerminalIcon />,
  },
  {
    id: "llm-records",
    group: "Evidence",
    label: "LLM Recording",
    href: "?destination=llm-records",
    icon: <RadioIcon />,
  },
  { id: "llm", group: "AI & Tools", label: "LLM", href: "?destination=llm", icon: <BrainIcon /> },
  {
    id: "agents",
    group: "AI & Tools",
    label: "Agent",
    href: "?destination=agents",
    icon: <BotIcon />,
  },
  {
    id: "skills",
    group: "AI & Tools",
    label: "Skill",
    href: "?destination=skills",
    icon: <SparklesIcon />,
  },
  {
    id: "tools",
    group: "AI & Tools",
    label: "Tools",
    href: "?destination=tools",
    icon: <WrenchIcon />,
  },
  { id: "mcp", group: "AI & Tools", label: "MCP", href: "?destination=mcp", icon: <PlugIcon /> },
  {
    id: "intercept",
    group: "Guardrails",
    label: "Interception Rules",
    href: "?destination=intercept",
    icon: <ShieldAlertIcon />,
  },
  {
    id: "asset-intercept",
    group: "Guardrails",
    label: "Asset Interception",
    href: "?destination=asset-intercept",
    icon: <BanIcon />,
  },
  {
    id: "approvals",
    group: "Guardrails",
    label: "Approval Records",
    href: "?destination=approvals",
    icon: <ClipboardListIcon />,
  },
  {
    id: "notify",
    group: "Administration",
    label: "Notifications",
    href: "?destination=notify",
    icon: <BellRingIcon />,
  },
  {
    id: "chat-bridge",
    group: "Administration",
    label: "Chat bot",
    href: "?destination=chat-bridge",
    icon: <SendIcon />,
  },
  {
    id: "logs",
    group: "Administration",
    label: "Logs",
    href: "?destination=logs",
    icon: <ScrollTextIcon />,
  },
  {
    id: "settings",
    group: "Administration",
    label: "System Settings",
    href: "?destination=settings",
    icon: <Settings2Icon />,
  },
];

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
