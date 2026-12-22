import { Option, Schema } from "effect";
import { browserCookies, type StringStore } from "./storage.ts";

export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export type ResolvedThemeMode = "light" | "dark";

export const THEME_PRESETS = [
  {
    value: "default",
    label: "Default",
    primary: { light: "oklch(0.205 0 0)", dark: "oklch(0.922 0 0)" },
  },
  {
    value: "brutalist",
    label: "Brutalist",
    primary: { light: "oklch(0.6489 0.237 26.9728)", dark: "oklch(0.7044 0.1872 23.1858)" },
  },
  {
    value: "neon",
    label: "Neon",
    primary: { light: "#00685f", dark: "#54eccd" },
  },
  {
    value: "soft-pop",
    label: "Soft Pop",
    primary: { light: "oklch(0.5106 0.2301 276.9656)", dark: "oklch(0.6801 0.1583 276.9349)" },
  },
  {
    value: "tangerine",
    label: "Tangerine",
    primary: { light: "oklch(0.64 0.17 36.44)", dark: "oklch(0.64 0.17 36.44)" },
  },
] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number]["value"];

/** The pinned reference registry's order and labels. */
export const FONT_OPTIONS = [
  { value: "geist", label: "Geist" },
  { value: "inter", label: "Inter" },
  { value: "notoSans", label: "Noto Sans" },
  { value: "nunitoSans", label: "Nunito Sans" },
  { value: "figtree", label: "Figtree" },
  { value: "roboto", label: "Roboto" },
  { value: "raleway", label: "Raleway" },
  { value: "dmSans", label: "DM Sans" },
  { value: "publicSans", label: "Public Sans" },
  { value: "outfit", label: "Outfit" },
  { value: "geistMono", label: "Geist Mono" },
  { value: "geistPixelSquare", label: "Geist Pixel Square" },
  { value: "jetBrainsMono", label: "JetBrains Mono" },
  { value: "notoSerif", label: "Noto Serif" },
  { value: "robotoSlab", label: "Roboto Slab" },
  { value: "merriweather", label: "Merriweather" },
  { value: "lora", label: "Lora" },
  { value: "playfairDisplay", label: "Playfair Display" },
] as const;
export type FontKey = (typeof FONT_OPTIONS)[number]["value"];

export const CONTENT_LAYOUTS = ["centered", "full-width"] as const;
export type ContentLayout = (typeof CONTENT_LAYOUTS)[number];

export const NAVBAR_STYLES = ["sticky", "scroll"] as const;
export type NavbarStyle = (typeof NAVBAR_STYLES)[number];

export const SIDEBAR_VARIANTS = ["inset", "sidebar", "floating"] as const;
export type SidebarVariant = (typeof SIDEBAR_VARIANTS)[number];

export const SIDEBAR_COLLAPSE_MODES = ["icon", "offcanvas"] as const;
export type SidebarCollapseMode = (typeof SIDEBAR_COLLAPSE_MODES)[number];

export interface Appearance {
  readonly mode: ThemeMode;
  readonly preset: ThemePreset;
  readonly font: FontKey;
  readonly contentLayout: ContentLayout;
  readonly navbarStyle: NavbarStyle;
  readonly sidebarVariant: SidebarVariant;
  readonly sidebarCollapsible: SidebarCollapseMode;
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: "light",
  preset: "default",
  font: "geist",
  contentLayout: "full-width",
  navbarStyle: "sticky",
  sidebarVariant: "floating",
  sidebarCollapsible: "icon",
};

/** The reference cookie names. Seven appearance selections, seven cookies. */
export const APPEARANCE_KEYS = {
  mode: "theme_mode",
  preset: "theme_preset",
  font: "font",
  contentLayout: "content_layout",
  navbarStyle: "navbar_style",
  sidebarVariant: "sidebar_variant",
  sidebarCollapsible: "sidebar_collapsible",
} as const;

const schemas = {
  mode: Schema.Literals(THEME_MODES),
  preset: Schema.Literals(THEME_PRESETS.map((preset) => preset.value)),
  font: Schema.Literals(FONT_OPTIONS.map((font) => font.value)),
  contentLayout: Schema.Literals(CONTENT_LAYOUTS),
  navbarStyle: Schema.Literals(NAVBAR_STYLES),
  sidebarVariant: Schema.Literals(SIDEBAR_VARIANTS),
  sidebarCollapsible: Schema.Literals(SIDEBAR_COLLAPSE_MODES),
} as const;

function decode<K extends keyof Appearance>(
  key: K,
  raw: string | null,
  fallback: Appearance[K],
): Appearance[K] {
  return Option.getOrElse(
    Schema.decodeUnknownOption(schemas[key])(raw),
    () => fallback,
  ) as Appearance[K];
}

/** Reads and validates each selection, falling back per value rather than failing the record. */
export function readAppearance(store: StringStore | null | undefined): Appearance {
  const read = (key: string) => {
    if (!store) return null;
    try {
      return store.read(key);
    } catch {
      return null;
    }
  };
  return {
    mode: decode("mode", read(APPEARANCE_KEYS.mode), DEFAULT_APPEARANCE.mode),
    preset: decode("preset", read(APPEARANCE_KEYS.preset), DEFAULT_APPEARANCE.preset),
    font: decode("font", read(APPEARANCE_KEYS.font), DEFAULT_APPEARANCE.font),
    contentLayout: decode(
      "contentLayout",
      read(APPEARANCE_KEYS.contentLayout),
      DEFAULT_APPEARANCE.contentLayout,
    ),
    navbarStyle: decode(
      "navbarStyle",
      read(APPEARANCE_KEYS.navbarStyle),
      DEFAULT_APPEARANCE.navbarStyle,
    ),
    sidebarVariant: decode(
      "sidebarVariant",
      read(APPEARANCE_KEYS.sidebarVariant),
      DEFAULT_APPEARANCE.sidebarVariant,
    ),
    sidebarCollapsible: decode(
      "sidebarCollapsible",
      read(APPEARANCE_KEYS.sidebarCollapsible),
      DEFAULT_APPEARANCE.sidebarCollapsible,
    ),
  };
}

/** Writes only the selections present, so changing one does not pin the other defaults. */
export function saveAppearance(
  store: StringStore | null | undefined,
  patch: Partial<Appearance>,
): void {
  for (const key of Object.keys(patch) as Array<keyof Appearance>) {
    const value = patch[key];
    if (value === undefined) continue;
    try {
      store?.write(APPEARANCE_KEYS[key], value);
    } catch {
      // A blocked cookie jar must not stop the interaction.
    }
  }
}

/** Removes the seven appearance selections. Language and sidebar open state are not touched. */
export function clearAppearance(store: StringStore | null | undefined): void {
  for (const key of Object.values(APPEARANCE_KEYS)) {
    try {
      store?.remove(key);
    } catch {
      // A blocked cookie jar must not stop the interaction.
    }
  }
}

export interface AppearanceRoot {
  setAttribute(name: string, value: string): void;
  classList: { toggle(token: string, force?: boolean): boolean };
  style: { colorScheme: string };
}

export function resolveThemeMode(mode: ThemeMode, prefersDark: boolean): ResolvedThemeMode {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

/** Applies one resolved appearance to the document element. */
export function applyAppearance(
  root: AppearanceRoot,
  appearance: Appearance,
  prefersDark = false,
): ResolvedThemeMode {
  const resolved = resolveThemeMode(appearance.mode, prefersDark);
  root.setAttribute("data-theme-mode", appearance.mode);
  root.setAttribute("data-theme-preset", appearance.preset);
  root.setAttribute("data-font", appearance.font);
  root.setAttribute("data-content-layout", appearance.contentLayout);
  root.setAttribute("data-navbar-style", appearance.navbarStyle);
  root.setAttribute("data-sidebar-variant", appearance.sidebarVariant);
  root.setAttribute("data-sidebar-collapsible", appearance.sidebarCollapsible);
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
  return resolved;
}

export function systemPrefersDark(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function applyAppearanceToDocument(
  appearance: Appearance,
  prefersDark = systemPrefersDark(),
): ResolvedThemeMode {
  if (typeof document === "undefined") return resolveThemeMode(appearance.mode, prefersDark);
  return applyAppearance(document.documentElement, appearance, prefersDark);
}

/** Call before the first render so a saved appearance paints without a flash. */
export function bootstrapAppearance(store: StringStore = browserCookies): Appearance {
  const appearance = readAppearance(store);
  applyAppearanceToDocument(appearance);
  return appearance;
}

/** Follow OS changes only while the selected mode is System. */
export function subscribeToSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  try {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (event: MediaQueryListEvent) => onChange(event.matches);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  } catch {
    return () => undefined;
  }
}
