import { useEffect, useRef, useState } from "react";
import {
  ChevronDownIcon,
  ChevronsUpDownIcon,
  CheckIcon,
  EllipsisVerticalIcon,
  LogOutIcon,
  SettingsIcon,
  UserRoundIcon,
} from "lucide-react";
import { useI18n } from "../i18n/index.ts";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "../ui/index.ts";
import type { Destination, ShellProps } from "./types.ts";

type SidebarProps = {
  brand: ShellProps["brand"];
  context: ShellProps["context"];
  account: ShellProps["account"];
  destinations: Destination[];
  activeHref: string;
  preferences: ShellProps["preferences"];
  onSelect: (destination: Destination) => void;
  onSignOut: () => void;
  /** Icon rail: labels are hidden and every group stays open. */
  rail: boolean;
  /** Overlay presentation, so the account menu opens above its trigger. */
  overlay: boolean;
  closedGroups: string[];
  onToggleGroup: (group: string) => void;
};

/**
 * Sidebar contents for the desktop card, the icon rail and the phone drawer.
 *
 * The navigation scrolls on its own so the profile stays reachable. Groups fold
 * independently of the rail, and the account menu hosts the preference slot
 * supplied by M1.6 plus the M1.4 sign-out callback.
 */
function Sidebar({
  brand,
  context,
  account,
  destinations,
  activeHref,
  preferences,
  onSelect,
  onSignOut,
  rail,
  overlay,
  closedGroups,
  onToggleGroup,
}: SidebarProps) {
  const { t } = useI18n();
  const groups = [...new Set(destinations.map((destination) => destination.group))].map(
    (group) => ({
      group,
      destinations: destinations.filter((destination) => destination.group === group),
    }),
  );

  return (
    <div data-slot="shell-sidebar" className="flex h-full min-h-0 flex-col">
      <div className={cn("flex flex-col gap-2 p-2", rail && "items-center")}>
        <Brand brand={brand} rail={rail} />
        <Context context={context} rail={rail} />
      </div>
      <nav aria-label={t("Destinations")} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map((group) => {
          const open = rail || !closedGroups.includes(group.group);
          return (
            <div key={group.group} className="flex flex-col py-2">
              {rail ? null : (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onToggleGroup(group.group)}
                  className="flex h-8 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 transition-colors outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  {group.group}
                  <ChevronDownIcon
                    aria-hidden
                    className={cn(
                      "ml-auto size-4 transition-transform motion-reduce:transition-none",
                      !open && "-rotate-90",
                    )}
                  />
                </button>
              )}
              {open ? (
                <ul className={cn("flex flex-col", rail && "items-center")}>
                  {group.destinations.map((destination) => (
                    <li key={destination.id} className={cn(!rail && "w-full")}>
                      <DestinationLink
                        destination={destination}
                        active={destination.href === activeHref}
                        rail={rail}
                        onSelect={onSelect}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </nav>
      <div className={cn("p-2", rail && "flex justify-center")}>
        <Profile
          account={account}
          rail={rail}
          overlay={overlay}
          preferences={preferences}
          onSignOut={onSignOut}
        />
      </div>
    </div>
  );
}

function Brand({ brand, rail }: { brand: ShellProps["brand"]; rail: boolean }) {
  return (
    <div className={cn("flex h-8 items-center gap-2 px-2", rail && "justify-center px-0")}>
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center [&_svg]:size-5",
          rail ? "size-8" : "size-10",
        )}
      >
        {brand.mark ?? <span className="text-sm font-semibold">{brand.name.slice(0, 1)}</span>}
      </span>
      <span className={cn("truncate text-base font-semibold tracking-tight", rail && "sr-only")}>
        {brand.name}
      </span>
    </div>
  );
}

function Context({ context, rail }: { context: ShellProps["context"]; rail: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="shell-context"
          className={cn(
            "flex h-12 items-center gap-2 rounded-md p-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent",
            rail && "size-8 p-0",
          )}
        >
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent [&_svg]:size-4"
          >
            {context.icon}
          </span>
          <span className={cn("grid min-w-0 leading-tight", rail && "sr-only")}>
            <span className="truncate text-sm font-medium">{context.label}</span>
            <span className="truncate text-xs text-muted-foreground">{context.detail}</span>
          </span>
          {!rail && (
            <ChevronsUpDownIcon aria-hidden className="ml-auto size-4 shrink-0 opacity-60" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={context.label} align="start" className="w-56 p-1">
        <button
          type="button"
          aria-current="true"
          onClick={() => setOpen(false)}
          className="flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent focus-visible:bg-accent"
        >
          {context.label}
          <CheckIcon aria-hidden className="ml-auto size-4" />
        </button>
      </PopoverContent>
    </Popover>
  );
}

function DestinationLink({
  destination,
  active,
  rail,
  onSelect,
}: {
  destination: Destination;
  active: boolean;
  rail: boolean;
  onSelect: (destination: Destination) => void;
}) {
  const link = (
    <a
      href={destination.href}
      aria-label={rail ? destination.label : undefined}
      aria-current={active ? "page" : undefined}
      aria-disabled={destination.disabled || undefined}
      onClick={(event) => {
        if (
          !destination.disabled &&
          (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        )
          return;
        event.preventDefault();
        if (!destination.disabled) onSelect(destination);
      }}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors outline-none",
        "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        rail && "size-8 justify-center px-0",
        active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
        destination.disabled &&
          "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-inherit",
      )}
    >
      <span aria-hidden className="shrink-0 [&_svg]:size-4">
        {destination.icon}
      </span>
      <span className={cn("truncate", rail && "hidden")}>{destination.label}</span>
    </a>
  );

  if (!rail) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{destination.label}</TooltipContent>
    </Tooltip>
  );
}

function Profile({
  account,
  rail,
  overlay,
  preferences,
  onSignOut,
}: {
  account: ShellProps["account"];
  rail: boolean;
  overlay: boolean;
  preferences: ShellProps["preferences"];
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "preferences">("menu");
  const panel = useRef<HTMLDivElement>(null);

  // The menu and the preference panel share one popover, so focus has to move
  // into the panel after the menu button is replaced.
  useEffect(() => {
    if (open && view === "preferences") {
      (panel.current?.querySelector<HTMLElement>('[role="combobox"]') ?? panel.current)?.focus();
    }
  }, [open, view]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setView("menu");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={rail ? `${account.name} ${t("Profile")}` : undefined}
          className={cn(
            "flex h-12 w-full items-center gap-2 rounded-md p-2 text-left transition-colors outline-none",
            "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
            "data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground",
            rail && "size-8 justify-center p-0",
          )}
        >
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted text-muted-foreground"
          >
            <UserRoundIcon className="size-4" />
          </span>
          <span className={cn("grid min-w-0 flex-1 leading-tight", rail && "hidden")}>
            <span className="truncate text-sm font-medium">{account.name}</span>
            <span className="truncate text-xs text-muted-foreground">{account.detail}</span>
          </span>
          <EllipsisVerticalIcon
            aria-hidden
            className={cn("size-4 shrink-0 text-muted-foreground", rail && "hidden")}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-label={view === "menu" ? t("Account menu") : t("Preferences")}
        side={overlay ? "top" : "right"}
        align={overlay ? "center" : "end"}
        // The trigger sits inside the card's footer inset, so the desktop panel
        // adds that inset and border to clear the sidebar.
        sideOffset={16}
        className={cn(
          "outline-none",
          view === "menu" ? "w-56 gap-0.5 p-1" : "max-h-[70dvh] w-72 overflow-y-auto p-0",
        )}
      >
        {view === "menu" ? (
          <>
            <button
              type="button"
              onClick={() => setView("preferences")}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SettingsIcon aria-hidden className="size-4" />
              {t("Preferences")}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-destructive outline-none hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOutIcon aria-hidden className="size-4" />
              {t("Sign out")}
            </button>
          </>
        ) : (
          preferences
        )}
      </PopoverContent>
    </Popover>
  );
}

export { Sidebar };
