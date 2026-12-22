import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from "react";
import { SearchIcon } from "lucide-react";
import { useI18n } from "../i18n/index.ts";
import { Dialog, DialogContent, DialogDescription, DialogTitle, Input, cn } from "../ui/index.ts";
import type { Destination } from "./types.ts";

type SearchDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: Destination[];
  activeHref: string;
  onNavigate: (destination: Destination) => void;
  /** Focus returns here when the dialog closes. */
  returnFocus: RefObject<HTMLButtonElement | null>;
};

/**
 * Destination search for the shell header and Ctrl/Cmd+J.
 *
 * The input keeps focus and names the highlighted option through
 * `aria-activedescendant`, so arrow keys, Enter and Escape work without
 * moving focus out of the combobox. Disabled destinations never appear.
 */
function SearchDialog({
  open,
  onOpenChange,
  destinations,
  activeHref,
  onNavigate,
  returnFocus,
}: SearchDialogProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const listId = useId();
  const term = query.trim().toLowerCase();
  const available = destinations.filter((destination) => !destination.disabled);
  const matches = term
    ? available.filter((destination) =>
        `${destination.group} ${destination.label}`.toLowerCase().includes(term),
      )
    : available;
  const active = matches[highlighted] ?? matches[0];
  const activeId = active ? `${listId}-${active.id}` : undefined;

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlighted(0);
  }, [open]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function select(destination: Destination) {
    onOpenChange(false);
    onNavigate(destination);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!matches.length) return;
      event.preventDefault();
      setHighlighted(
        (index) => (index + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length,
      );
    } else if (event.key === "Enter" && active) {
      event.preventDefault();
      select(active);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[10vh] max-w-[calc(100%-2rem)] translate-y-0 gap-0 p-0 sm:max-w-lg"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">{t("Search destinations")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("Filter the sidebar destinations by name or group.")}
        </DialogDescription>
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <Input
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            autoComplete="off"
            placeholder={t("Search destinations…")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlighted(0);
            }}
            onKeyDown={handleKeyDown}
            className="h-11 flex-1 border-0 bg-transparent px-0 focus-visible:ring-0 dark:bg-transparent"
          />
        </div>
        {matches.length ? (
          <ul
            id={listId}
            role="listbox"
            aria-label={t("Destinations")}
            className="max-h-80 overflow-y-auto p-1"
          >
            {matches.map((destination, index) => (
              <li
                key={destination.id}
                id={`${listId}-${destination.id}`}
                role="option"
                aria-selected={destination === active}
                onPointerMove={() => setHighlighted(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(destination)}
                className={cn(
                  "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm select-none",
                  destination === active && "bg-accent text-accent-foreground",
                )}
              >
                <span aria-hidden className="shrink-0 [&_svg]:size-4">
                  {destination.icon}
                </span>
                <span className="truncate">{destination.label}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {destination.group}
                </span>
                {destination.href === activeHref && (
                  <span className="sr-only">{t("Current page")}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="px-3 py-8 text-center text-sm text-muted-foreground">
            {t("No destinations match “{query}”.", { query: query.trim() })}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export { SearchDialog };
