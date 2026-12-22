// Mounted by Playwright only. A shell-shaped fixture with no shell import.
import { RegistryProvider } from "@effect/atom-react";
import {
  Bot,
  Boxes,
  Bug,
  ChevronDown,
  ChevronsUpDown,
  Database,
  FileSearch,
  Gauge,
  Globe,
  LayoutDashboard,
  Layers,
  ListChecks,
  MessageSquare,
  MoreVertical,
  Search,
  Shield,
  Terminal,
  Wrench,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { bootstrapLocale, useI18n } from "../i18n/index.ts";
import "../ui/styles/theme.css";
import { bootstrapAppearance, PreferenceControls } from "./index.ts";
import "./styles.css";

function NavItem({
  icon: Icon,
  label,
}: {
  readonly icon: typeof LayoutDashboard;
  readonly label: string;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm">
      <Icon aria-hidden className="size-4 text-muted-foreground" />
      <span>{label}</span>
    </div>
  );
}

function Group({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
        <span>{label}</span>
        <ChevronDown aria-hidden className="size-3.5" />
      </div>
      {children}
    </div>
  );
}

function Preview() {
  const [open, setOpen] = useState(!location.hash.includes("closed"));
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 47.99rem)").matches);
  const { t } = useI18n();
  useEffect(() => {
    const media = window.matchMedia("(max-width: 47.99rem)");
    const onChange = () => setCompact(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return (
    <div className="relative flex min-h-dvh overflow-hidden bg-background text-foreground">
      <aside className="flex w-[17rem] shrink-0 flex-col border-r bg-sidebar p-2 max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-10 max-md:w-72">
        <div className="flex items-center gap-2 px-2 py-3 text-base font-semibold">
          <span className="grid size-6 place-items-center rounded-full bg-foreground text-xs text-background">
            ✳
          </span>
          SmartEx
        </div>
        <button
          type="button"
          className="mb-3 flex w-full items-center gap-2 rounded-lg border bg-background px-2 py-2 text-left"
        >
          <Layers aria-hidden className="size-4 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{t("All companies")}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {t("Every target in view")}
            </span>
          </span>
          <ChevronsUpDown aria-hidden className="size-4 text-muted-foreground" />
        </button>
        <nav className="flex-1 space-y-3 overflow-y-auto">
          <Group label={t("Overview")}>
            <NavItem icon={LayoutDashboard} label={t("Dashboard")} />
            <NavItem icon={MessageSquare} label={t("Chat")} />
          </Group>
          <Group label={t("Engagements")}>
            <NavItem icon={ListChecks} label={t("Tasks")} />
            <NavItem icon={FileSearch} label={t("Findings")} />
            <NavItem icon={Boxes} label={t("Assets")} />
            <NavItem icon={Database} label={t("Asset Sync")} />
            <NavItem icon={Shield} label={t("Workspace")} />
          </Group>
          <Group label={t("Evidence")}>
            <NavItem icon={Gauge} label={t("Traffic")} />
            <NavItem icon={Globe} label={t("Browser")} />
            <NavItem icon={Terminal} label={t("Tool Execution")} />
            <NavItem icon={Bot} label={t("LLM Recording")} />
          </Group>
          <Group label={t("AI & Tools")}>
            <NavItem icon={Bot} label={t("LLM")} />
            <NavItem icon={Bot} label={t("Agent")} />
            <NavItem icon={Bug} label={t("Skill")} />
            <NavItem icon={Wrench} label={t("Tools")} />
            <NavItem icon={Boxes} label={t("MCP")} />
          </Group>
        </nav>
        <div className="mt-3 border-t pt-2">
          <PreferenceControls open={open} onOpenChange={setOpen} side={compact ? "top" : "right"}>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-sidebar-accent"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs">
                D
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">Demo user</span>
                <span className="block truncate text-xs text-muted-foreground">
                  demo@example.test
                </span>
              </span>
              <MoreVertical aria-hidden className="size-4 text-muted-foreground" />
            </button>
          </PreferenceControls>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        <div className="flex h-12 items-center gap-4 border-b px-6">
          <span className="flex w-56 items-center gap-2 rounded-lg border px-2 py-1.5 text-sm text-muted-foreground">
            <Search aria-hidden className="size-4" />
            {t("Search")}
            <kbd className="ml-auto rounded border bg-muted px-1.5 text-[0.7rem]">⌘ J</kbd>
          </span>
        </div>
        <div className="space-y-4 p-6">
          <div>
            <h1 className="text-xl font-semibold">{t("System logs")}</h1>
            <p className="text-sm text-muted-foreground">
              {t("Live backend log stream (planner / worker / database / traffic …)")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="h-8 w-80 max-w-full rounded-lg border px-2 py-1.5 text-xs text-muted-foreground">
              {t("Filter (text / tag)…")}
            </span>
            {[t("All"), t("info"), t("warn"), t("error"), t("Pause"), t("Clear")].map((label) => (
              <span key={label} className="rounded-lg border px-2.5 py-1.5 text-xs">
                {label}
              </span>
            ))}
            <span className="ml-auto text-xs text-muted-foreground">
              {t("{count} lines", { count: 0 })} ·{" "}
              <span className="text-amber-600">{t("{count} warnings", { count: 0 })}</span> ·{" "}
              <span className="text-destructive">{t("{count} errors", { count: 0 })}</span>
            </span>
          </div>
          <div className="grid min-h-96 place-items-center rounded-xl border text-sm text-muted-foreground">
            {t("No logs yet.")}
          </div>
        </div>
      </main>
    </div>
  );
}

bootstrapAppearance();
bootstrapLocale();

createRoot(document.getElementById("root")!).render(
  <RegistryProvider>
    <Preview />
  </RegistryProvider>,
);
