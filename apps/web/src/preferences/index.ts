/**
 * Preference controls and display state for the shell's profile slot.
 *
 * Call `bootstrapAppearance()` and the i18n `bootstrapLocale()` before
 * `createRoot` so saved settings reach the first paint. The shell owns the
 * profile trigger and the popover's open state.
 */
export {
  APPEARANCE_KEYS,
  applyAppearance,
  applyAppearanceToDocument,
  type Appearance,
  type AppearanceRoot,
  bootstrapAppearance,
  clearAppearance,
  CONTENT_LAYOUTS,
  DEFAULT_APPEARANCE,
  FONT_OPTIONS,
  type FontKey,
  NAVBAR_STYLES,
  type NavbarStyle,
  readAppearance,
  resolveThemeMode,
  type ResolvedThemeMode,
  saveAppearance,
  SIDEBAR_COLLAPSE_MODES,
  type SidebarCollapseMode,
  SIDEBAR_VARIANTS,
  type SidebarVariant,
  subscribeToSystemTheme,
  systemPrefersDark,
  THEME_MODES,
  THEME_PRESETS,
  type ThemeMode,
  type ThemePreset,
} from "./appearance.ts";
export {
  PreferenceControls,
  PreferenceFields,
  type PreferenceControlsProps,
  type PreferenceFieldsProps,
} from "./preferences.tsx";
export { appearanceAtom, useAppearance, type AppearanceController } from "./state.ts";
export {
  browserCookies,
  cookieString,
  parseCookie,
  SEVEN_DAYS_SECONDS,
  type StringStore,
} from "./storage.ts";
