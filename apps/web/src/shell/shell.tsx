import { useCallback, useEffect, useRef, useState } from "react";
import { PanelLeftIcon, SearchIcon } from "lucide-react";
import { useI18n } from "../i18n/index.ts";
import {
  Button,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  TooltipProvider,
  cn,
} from "../ui/index.ts";
import { SearchDialog } from "./search-dialog.tsx";
import { Sidebar } from "./sidebar.tsx";
import {
  readClosedGroups,
  readSidebarOpen,
  writeClosedGroups,
  writeSidebarOpen,
} from "./storage.ts";
import type { Destination, ShellProps } from "./types.ts";

// Matches Tailwind's md breakpoint, so the drawer and the desktop sidebar never
// show at the same width.
const DESKTOP_QUERY = "(min-width: 48rem)";

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => !window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(DESKTOP_QUERY);
    const update = () => setIsMobile(!query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return isMobile;
}

/**
 * The shared application shell.
 *
 * It owns layout, navigation, the phone drawer and the account menu. Page
 * content arrives as children, appearance controls arrive as `preferences` and
 * sign-out is reported through `onSignOut`, so no feature or access logic lives
 * here. Desktop collapse lasts seven days; the drawer is a separate, initially
 * closed surface whose open state survives a width round trip until reload.
 * The appearance settings that describe this layout arrive as props.
 */
function Shell({
  brand,
  context,
  account,
  destinations,
  activeHref,
  onNavigate,
  onSignOut,
  preferences,
  collapseMode = "icon",
  sidebarVariant = "floating",
  contentLayout = "full-width",
  navbarStyle = "sticky",
  children,
}: ShellProps) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const [desktopOpen, setDesktopOpen] = useState(readSidebarOpen);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [closedGroups, setClosedGroups] = useState(readClosedGroups);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);

  const overlay = isMobile || (!desktopOpen && collapseMode === "offcanvas");
  const overlayOpen = overlay && drawerOpen;

  const toggleNavigation = useCallback(() => {
    if (overlay) {
      setDrawerOpen((open) => !open);
      return;
    }
    writeSidebarOpen(!desktopOpen);
    setDesktopOpen(!desktopOpen);
  }, [desktopOpen, overlay]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) {
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== "b" && key !== "j") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('[contenteditable="true"]') ||
          target.matches("input, textarea, select"))
      ) {
        return;
      }
      event.preventDefault();
      if (key === "j") setSearchOpen(true);
      else toggleNavigation();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleNavigation]);

  function toggleGroup(group: string) {
    const next = closedGroups.includes(group)
      ? closedGroups.filter((id) => id !== group)
      : [...closedGroups, group];
    writeClosedGroups(next);
    setClosedGroups(next);
  }

  function select(destination: Destination) {
    setDrawerOpen(false);
    onNavigate(destination);
  }

  const shortcut = /mac/i.test(navigator.userAgent) ? "⌘ J" : "Ctrl J";
  const navigationOpen = overlay ? overlayOpen : desktopOpen;
  const contentOffset = desktopOpen
    ? "md:pl-[17rem]"
    : collapseMode === "icon"
      ? "md:pl-16"
      : "md:pl-0";
  const floating = sidebarVariant === "floating";
  const sidebar = (rail: boolean, onOverlay: boolean) => (
    <Sidebar
      brand={brand}
      context={context}
      account={account}
      destinations={destinations}
      activeHref={activeHref}
      preferences={preferences}
      onSelect={select}
      onSignOut={onSignOut}
      rail={rail}
      overlay={onOverlay}
      closedGroups={closedGroups}
      onToggleGroup={toggleGroup}
    />
  );

  return (
    <TooltipProvider>
      <div className="min-h-dvh bg-background text-foreground">
        {desktopOpen || collapseMode === "icon" ? (
          <aside
            aria-label={t("Navigation")}
            className={cn(
              "fixed inset-y-0 left-0 z-30 hidden md:block",
              floating ? "p-2" : "p-0",
              desktopOpen ? "w-[17rem]" : "w-16",
            )}
          >
            <div
              data-slot="shell-card"
              className={cn(
                "h-full overflow-hidden bg-sidebar text-sidebar-foreground",
                floating ? "rounded-xl border shadow-sm" : "border-r",
              )}
            >
              {sidebar(!desktopOpen, false)}
            </div>
          </aside>
        ) : null}
        <div className={cn("flex min-h-dvh flex-col", contentOffset)}>
          <div
            data-slot={sidebarVariant === "inset" ? "shell-content-card" : undefined}
            className={cn(
              "flex flex-col",
              sidebarVariant === "inset"
                ? "m-2 min-h-[calc(100dvh-1rem)] rounded-xl border bg-background"
                : "min-h-dvh",
            )}
          >
            <header
              className={cn(
                "z-20 flex h-12 shrink-0 items-center gap-1 border-b bg-background px-3",
                navbarStyle === "sticky" ? "sticky top-0" : "relative",
              )}
            >
              <Button
                ref={toggleRef}
                variant="ghost"
                size="icon-sm"
                className="-ml-1"
                aria-label={t("Toggle navigation")}
                aria-expanded={navigationOpen}
                onClick={toggleNavigation}
              >
                <PanelLeftIcon />
              </Button>
              <div
                role="separator"
                aria-orientation="vertical"
                className="mx-1 h-4 w-px bg-border"
              />
              <Button
                ref={searchRef}
                variant="ghost"
                size="sm"
                className="gap-2 px-2 font-normal text-muted-foreground"
                onClick={() => setSearchOpen(true)}
                aria-keyshortcuts="Meta+J Control+J"
              >
                <SearchIcon aria-hidden />
                <span>{t("Search")}</span>
                <kbd
                  aria-hidden
                  className="inline-flex h-5 items-center rounded border bg-muted px-1.5 font-medium text-[10px]"
                >
                  {shortcut}
                </kbd>
              </Button>
            </header>
            <main
              className={cn(
                "flex-1 px-4 py-6 md:px-6",
                contentLayout === "centered" && "mx-auto w-full max-w-4xl",
              )}
            >
              {children}
            </main>
          </div>
        </div>
        <Drawer open={overlayOpen} onOpenChange={setDrawerOpen}>
          <DrawerContent
            className="w-72 gap-0 bg-sidebar p-0"
            onCloseAutoFocus={(event) => {
              // The header button opens this drawer, so focus returns there
              // rather than to the element Radix would remember.
              event.preventDefault();
              toggleRef.current?.focus();
            }}
          >
            <DrawerTitle className="sr-only">{t("Navigation")}</DrawerTitle>
            <DrawerDescription className="sr-only">
              {t("Destinations and account.")}
            </DrawerDescription>
            {sidebar(false, isMobile)}
          </DrawerContent>
        </Drawer>
        <SearchDialog
          open={searchOpen}
          onOpenChange={setSearchOpen}
          destinations={destinations}
          activeHref={activeHref}
          onNavigate={select}
          returnFocus={searchRef}
        />
      </div>
    </TooltipProvider>
  );
}

export { Shell };
