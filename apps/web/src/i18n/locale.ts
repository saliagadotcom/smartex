import type { Dictionary } from "./dictionary.ts";
import { es } from "./locales/es.ts";
import { fr } from "./locales/fr.ts";
import { id } from "./locales/id.ts";
import { ptBR } from "./locales/pt-BR.ts";
import { tr } from "./locales/tr.ts";
import { vi } from "./locales/vi.ts";
import { zhCN } from "./locales/zh-CN.ts";
import { zhTW } from "./locales/zh-TW.ts";

export type Locale = "tr" | "en" | "es" | "fr" | "id" | "pt-BR" | "zh-CN" | "zh-TW" | "vi";

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALES: ReadonlyArray<{ readonly code: Locale; readonly label: string }> = [
  { code: "tr", label: "Türkçe" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "pt-BR", label: "Português" },
  { code: "zh-CN", label: "简体中文" },
  { code: "zh-TW", label: "繁體中文（台灣）" },
  { code: "vi", label: "Tiếng Việt" },
];

const DICTIONARIES: Record<Exclude<Locale, "en">, Dictionary> = {
  tr,
  es,
  fr,
  id,
  "pt-BR": ptBR,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  vi,
};

const INTL_LOCALES: Record<Locale, string> = {
  tr: "tr-TR",
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  id: "id-ID",
  "pt-BR": "pt-BR",
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  vi: "vi-VN",
};

export const LOCALE_STORAGE_KEY = "smartex.locale";

/** Matches one browser tag: full tag first, then base language, with Traditional Chinese for Hant/TW/HK/MO. */
export function matchLocale(tag: string): Locale | null {
  const normalized = tag.trim().toLowerCase().replaceAll("_", "-");
  if (!normalized) return null;
  if (normalized === "zh" || normalized.startsWith("zh-")) {
    return /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(normalized) ? "zh-TW" : "zh-CN";
  }
  const exact = LOCALES.find((locale) => locale.code.toLowerCase() === normalized);
  if (exact) return exact.code;
  const base = normalized.split("-")[0];
  return LOCALES.find((locale) => locale.code.toLowerCase().split("-")[0] === base)?.code ?? null;
}

/** Saved choice, then browser languages in order, then English. */
export function resolveLocale(
  saved: string | null | undefined,
  languages: readonly string[],
): Locale {
  const stored = LOCALES.find((locale) => locale.code === saved);
  if (stored) return stored.code;
  for (const language of languages) {
    const matched = matchLocale(language);
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LocaleEnvironment {
  readonly storage?: LocaleStorage | null;
  readonly languages?: readonly string[];
}

function browserStorage(): LocaleStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function browserLanguages(): readonly string[] {
  if (typeof window === "undefined" || typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

export function readSavedLocale(storage: LocaleStorage | null | undefined): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Returns whether the choice was stored. A blocked write still allows the tab to reload. */
export function saveLocale(storage: LocaleStorage | null | undefined, locale: Locale): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}

export function detectLocale(environment?: LocaleEnvironment): Locale {
  if (!environment && typeof window === "undefined") return DEFAULT_LOCALE;
  const storage = environment ? (environment.storage ?? null) : browserStorage();
  const languages = environment?.languages ?? browserLanguages();
  return resolveLocale(readSavedLocale(storage), languages);
}

export function intlLocale(locale: Locale): string {
  return INTL_LOCALES[locale];
}

export type TVars = Record<string, string | number>;

export type Translator = (key: string, vars?: TVars) => string;

/** The English source text is the key. A missing entry falls back to English. */
export function translate(locale: Locale, key: string, vars?: TVars): string {
  const text = locale === "en" ? key : (DICTIONARIES[locale][key] ?? key);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

export function createTranslator(locale: Locale): Translator {
  return (key, vars) => translate(locale, key, vars);
}

function reloadPage(): void {
  if (typeof window !== "undefined") window.location.reload();
}

export interface LocaleChangeOptions {
  readonly storage?: LocaleStorage | null;
  readonly languages?: readonly string[];
  readonly reload?: () => void;
}

/**
 * Stores the choice and reloads this tab. Other tabs adopt it on their next load.
 * A denied storage write does not prevent the reload.
 */
export function changeLocale(next: Locale, options: LocaleChangeOptions = {}): boolean {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const current = resolveLocale(readSavedLocale(storage), options.languages ?? browserLanguages());
  if (next === current) return false;
  const saved = saveLocale(storage, next);
  (options.reload ?? reloadPage)();
  return saved;
}

export function applyLocale(locale: Locale, root: { lang: string } | undefined): void {
  if (root) root.lang = locale;
}

/** Call before the first render so `lang` and translations agree with the saved choice. */
export function bootstrapLocale(environment?: LocaleEnvironment): Locale {
  const locale = detectLocale(environment);
  applyLocale(locale, typeof document === "undefined" ? undefined : document.documentElement);
  return locale;
}
