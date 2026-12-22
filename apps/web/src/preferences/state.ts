import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";
import {
  applyAppearanceToDocument,
  type Appearance,
  clearAppearance,
  DEFAULT_APPEARANCE,
  readAppearance,
  type ResolvedThemeMode,
  resolveThemeMode,
  saveAppearance,
  subscribeToSystemTheme,
  systemPrefersDark,
} from "./appearance.ts";
import { browserCookies } from "./storage.ts";

/** The shared browser selection. Every reader sees the same appearance. */
export const appearanceAtom = Atom.make(readAppearance(browserCookies));

export interface AppearanceController {
  readonly appearance: Appearance;
  readonly resolvedMode: ResolvedThemeMode;
  update(patch: Partial<Appearance>): void;
  reset(): void;
}

/**
 * Reads and changes the shared appearance. `bootstrapAppearance` should run
 * before the first render; this hook repairs the document on mount and follows
 * the OS while System is selected.
 */
export function useAppearance(): AppearanceController {
  const appearance = useAtomValue(appearanceAtom);
  const setAppearance = useAtomSet(appearanceAtom);
  const [resolvedMode, setResolvedMode] = useState<ResolvedThemeMode>(() =>
    resolveThemeMode(appearance.mode, systemPrefersDark()),
  );

  const update = (patch: Partial<Appearance>) => {
    const next = { ...appearance, ...patch };
    saveAppearance(browserCookies, patch);
    applyAppearanceToDocument(next);
    setAppearance(next);
  };

  const reset = () => {
    clearAppearance(browserCookies);
    applyAppearanceToDocument(DEFAULT_APPEARANCE);
    setAppearance(DEFAULT_APPEARANCE);
  };

  useEffect(() => {
    const apply = (prefersDark = systemPrefersDark()) =>
      setResolvedMode(applyAppearanceToDocument(appearance, prefersDark));
    apply();
    if (appearance.mode !== "system") return;
    return subscribeToSystemTheme(apply);
  }, [appearance]);

  return { appearance, resolvedMode, update, reset };
}
