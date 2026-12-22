import { expect, test } from "vitest";
import { accessCopy } from "../../apps/web/src/i18n/access.ts";
import { destinations } from "../../apps/web/src/shell/destinations.tsx";
import {
  applyAppearance,
  type Appearance,
  type AppearanceRoot,
  APPEARANCE_KEYS,
  bootstrapAppearance,
  clearAppearance,
  DEFAULT_APPEARANCE,
  readAppearance,
  resolveThemeMode,
  saveAppearance,
} from "../../apps/web/src/preferences/appearance.ts";
import {
  cookieString,
  parseCookie,
  SEVEN_DAYS_SECONDS,
  type StringStore,
} from "../../apps/web/src/preferences/storage.ts";
import {
  changeLocale,
  detectLocale,
  type LocaleStorage,
  LOCALES,
  resolveLocale,
  translate,
} from "../../apps/web/src/i18n/locale.ts";

function memoryStore(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    read: (key: string) => values.get(key) ?? null,
    write: (key: string, value: string) => {
      values.set(key, value);
    },
    remove: (key: string) => {
      values.delete(key);
    },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  } satisfies StringStore & LocaleStorage & { values: Map<string, string> };
}

const denied: StringStore = {
  read() {
    throw new Error("storage denied");
  },
  write() {
    throw new Error("storage denied");
  },
  remove() {
    throw new Error("storage denied");
  },
};

function appearanceRoot() {
  const attributes = new Map<string, string>();
  const classes = new Set<string>();
  const root = {
    attributes,
    classes,
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
    classList: {
      toggle(name: string, force?: boolean) {
        if (force) classes.add(name);
        else classes.delete(name);
        return force ?? !classes.has(name);
      },
    },
    style: { colorScheme: "" },
  } satisfies AppearanceRoot & { attributes: Map<string, string>; classes: Set<string> };
  return root;
}

const NON_DEFAULT: Appearance = {
  mode: "dark",
  preset: "tangerine",
  font: "lora",
  contentLayout: "centered",
  navbarStyle: "scroll",
  sidebarVariant: "inset",
  sidebarCollapsible: "offcanvas",
};

test("a fresh browser gets the reference defaults without writing anything", () => {
  const store = memoryStore();
  expect(DEFAULT_APPEARANCE).toEqual({
    mode: "light",
    preset: "default",
    font: "geist",
    contentLayout: "full-width",
    navbarStyle: "sticky",
    sidebarVariant: "floating",
    sidebarCollapsible: "icon",
  });
  expect(readAppearance(store)).toEqual(DEFAULT_APPEARANCE);
  expect(store.values.size).toBe(0);
});

test("invalid or retired stored values fall back one selection at a time", () => {
  const allInvalid = memoryStore({
    theme_mode: "sepia",
    theme_preset: "retired-preset",
    font: "gone-font",
    content_layout: "weird",
    navbar_style: "bogus",
    sidebar_variant: "nope",
    sidebar_collapsible: "nope",
  });
  expect(readAppearance(allInvalid)).toEqual(DEFAULT_APPEARANCE);

  const mixed = memoryStore({
    theme_mode: "dark",
    theme_preset: "retired-preset",
    font: "geistMono",
  });
  expect(readAppearance(mixed)).toEqual({
    ...DEFAULT_APPEARANCE,
    mode: "dark",
    font: "geistMono",
  });
});

test("each appearance selection is stored under its reference key", () => {
  const store = memoryStore();
  saveAppearance(store, NON_DEFAULT);
  expect([...store.values.keys()].sort()).toEqual(Object.values(APPEARANCE_KEYS).sort());
  expect(store.values.get("theme_mode")).toBe("dark");
  expect(store.values.get("theme_preset")).toBe("tangerine");
  expect(store.values.get("font")).toBe("lora");
  expect(store.values.get("content_layout")).toBe("centered");
  expect(store.values.get("navbar_style")).toBe("scroll");
  expect(store.values.get("sidebar_variant")).toBe("inset");
  expect(store.values.get("sidebar_collapsible")).toBe("offcanvas");
  expect(readAppearance(store)).toEqual(NON_DEFAULT);
});

test("changing one selection does not pin the other defaults", () => {
  const store = memoryStore();
  saveAppearance(store, { mode: "dark" });
  expect([...store.values.keys()]).toEqual(["theme_mode"]);
  saveAppearance(store, { preset: "neon", font: "lora" });
  expect([...store.values.keys()].sort()).toEqual(["font", "theme_mode", "theme_preset"]);
});

test("appearance cookies live for seven days", () => {
  expect(SEVEN_DAYS_SECONDS).toBe(604800);
  expect(cookieString("theme_mode", "dark")).toBe(
    "theme_mode=dark; Max-Age=604800; Path=/; SameSite=Lax",
  );
  expect(parseCookie("theme_mode=dark; font=geist", "theme_mode")).toBe("dark");
  expect(parseCookie("font=DM%20Sans", "font")).toBe("DM Sans");
  expect(parseCookie("font=broken%", "font")).toBe("broken%");
  expect(parseCookie("theme_mode=dark", "missing")).toBeNull();
});

test("reset clears the seven appearance selections and leaves language and sidebar open state", () => {
  const store = memoryStore({
    theme_mode: "dark",
    theme_preset: "neon",
    font: "lora",
    content_layout: "centered",
    navbar_style: "scroll",
    sidebar_variant: "inset",
    sidebar_collapsible: "offcanvas",
    "smartex.locale": "zh-TW",
    sidebar_state: "open",
  });
  clearAppearance(store);
  expect([...store.values.keys()].sort()).toEqual(["sidebar_state", "smartex.locale"]);
  expect(readAppearance(store)).toEqual(DEFAULT_APPEARANCE);
});

test("applying appearance sets every attribute and resolves system mode", () => {
  const root = appearanceRoot();
  expect(applyAppearance(root, NON_DEFAULT)).toBe("dark");
  expect(Object.fromEntries(root.attributes)).toEqual({
    "data-theme-mode": "dark",
    "data-theme-preset": "tangerine",
    "data-font": "lora",
    "data-content-layout": "centered",
    "data-navbar-style": "scroll",
    "data-sidebar-variant": "inset",
    "data-sidebar-collapsible": "offcanvas",
  });
  expect(root.classes.has("dark")).toBe(true);
  expect(root.style.colorScheme).toBe("dark");

  expect(resolveThemeMode("system", true)).toBe("dark");
  expect(resolveThemeMode("system", false)).toBe("light");
  expect(resolveThemeMode("light", true)).toBe("light");
  expect(applyAppearance(root, { ...DEFAULT_APPEARANCE, mode: "system" }, true)).toBe("dark");
  expect(root.attributes.get("data-theme-mode")).toBe("system");
  expect(root.classes.has("dark")).toBe(true);
  expect(applyAppearance(root, { ...DEFAULT_APPEARANCE, mode: "system" }, false)).toBe("light");
  expect(root.classes.has("dark")).toBe(false);
  expect(root.style.colorScheme).toBe("light");
});

test("a denied cookie jar never throws while reading, writing or resetting", () => {
  expect(readAppearance(denied)).toEqual(DEFAULT_APPEARANCE);
  expect(readAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  expect(readAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
  expect(() => saveAppearance(denied, NON_DEFAULT)).not.toThrow();
  expect(() => clearAppearance(denied)).not.toThrow();
  expect(bootstrapAppearance(memoryStore({ theme_mode: "dark" }))).toEqual({
    ...DEFAULT_APPEARANCE,
    mode: "dark",
  });
  expect(() => bootstrapAppearance(denied)).not.toThrow();
});

test("the nine locales keep the reference order and native labels", () => {
  expect(LOCALES.map((locale) => locale.code)).toEqual([
    "tr",
    "en",
    "es",
    "fr",
    "id",
    "pt-BR",
    "zh-CN",
    "zh-TW",
    "vi",
  ]);
  expect(LOCALES[0]?.label).toBe("Türkçe");
  expect(LOCALES[5]?.label).toBe("Português");
  expect(LOCALES[7]?.label).toBe("繁體中文（台灣）");
});

test("a saved Traditional Chinese choice overrides a French browser", () => {
  expect(resolveLocale("zh-TW", ["fr-FR", "en-US"])).toBe("zh-TW");
  expect(translate("zh-TW", "Preferences")).toBe("偏好設定");
  expect(translate("fr", "Preferences")).toBe("Préférences");
});

test("browser languages fall back in order, matching full tags then base languages", () => {
  expect(resolveLocale(null, ["fr-CA"])).toBe("fr");
  expect(resolveLocale(null, ["pt-PT"])).toBe("pt-BR");
  expect(resolveLocale(null, ["zh-Hant-HK"])).toBe("zh-TW");
  expect(resolveLocale(null, ["zh-SG"])).toBe("zh-CN");
  expect(resolveLocale(null, ["de-DE"])).toBe("en");
  expect(resolveLocale("unsupported", ["es-MX"])).toBe("es");
  expect(resolveLocale("fr", ["zh-TW"])).toBe("fr");
  expect(resolveLocale(null, ["de-DE", "vi-VN"])).toBe("vi");
  expect(resolveLocale(null, [])).toBe("en");
});

test.each(LOCALES.filter(({ code }) => code !== "en"))(
  "$code localizes first run and navigation",
  ({ code }) => {
    const access = [
      ...Object.values(accessCopy),
      "Set initial password",
      "Setup token",
      "Enter the setup token",
      "New password",
      "At least 12 characters",
      "Confirm password",
      "Enter the password again",
      "Set password and sign in",
      "Enter the setup token.",
      "Use at least 12 characters.",
      "The passwords do not match.",
      "That setup token was rejected. Check the token and try again.",
      "The service rejected that password. Check the length and try again.",
      "The service is unavailable. Try again.",
      "Checking access",
      "Checking installation state",
      "Cannot confirm initialization state",
      "Service unavailable",
      "Retry",
      "Sign in",
      "Username",
      "Password",
      "Enter your password",
      "Sign-in failed. Check the password and try again.",
      "Sign-in did not finish. Try again.",
      "Cannot reach the service to check sign-in status.",
      "You are signed out.",
      "I have read and agree to",
      "Terms of Use",
      "Terms of Use text",
      "Provisional copy, pending approval",
      "Close",
      "Cancel",
      "Agree",
    ];
    const navigation = new Set(destinations.flatMap(({ group, label }) => [group, label]));
    // Acronyms and cognates can legitimately have the same spelling as in English.
    const unchanged = new Set(["MCP", "LLM"]);
    if (["es", "fr", "pt-BR"].includes(code)) unchanged.add("Chat");
    if (code === "fr") unchanged.add("Agent").add("Administration").add("Notifications");
    for (const key of [...access, ...navigation, "System logs"]) {
      const value = translate(code, key);
      expect(value.trim(), key).not.toBe("");
      if (!unchanged.has(key)) expect(value, key).not.toBe(key);
    }
    expect(translate(code, "Logs")).not.toBe(translate(code, "System logs"));
  },
);

test("missing strings fall back to English and placeholders interpolate", () => {
  expect(translate("fr", "Service unavailable")).toBe("Service indisponible");
  expect(translate("fr", "Missing translation")).toBe("Missing translation");
  expect(translate("fr", "{count} lines", { count: 3 })).toBe("3 lignes");
  expect(translate("en", "{count} lines", { count: 3 })).toBe("3 lines");
  expect(translate("fr", "{count} lines", {})).toBe("{count} lignes");
  expect(translate("fr", "Not translated", { count: 2 })).toBe("Not translated");
});

test("detectLocale prefers the saved choice and tolerates denied storage", () => {
  const store = memoryStore({ "smartex.locale": "vi" });
  expect(detectLocale({ storage: store, languages: ["fr-FR"] })).toBe("vi");
  expect(
    detectLocale({
      storage: {
        getItem() {
          throw new Error("denied");
        },
        setItem() {
          throw new Error("denied");
        },
      },
      languages: ["fr-FR"],
    }),
  ).toBe("fr");
  expect(detectLocale({ storage: null, languages: [] })).toBe("en");
});

test("a language change reloads this tab even when storage denies the write", () => {
  let reloads = 0;
  const reload = () => {
    reloads += 1;
  };
  expect(
    changeLocale("fr", {
      storage: {
        getItem: () => null,
        setItem() {
          throw new Error("denied");
        },
      },
      reload,
    }),
  ).toBe(false);
  expect(reloads).toBe(1);

  const alreadyFrench = memoryStore({ "smartex.locale": "fr" });
  expect(changeLocale("fr", { storage: alreadyFrench, languages: ["en-US"], reload })).toBe(false);
  expect(reloads).toBe(1);

  const store = memoryStore();
  expect(changeLocale("zh-TW", { storage: store, reload })).toBe(true);
  expect(store.values.get("smartex.locale")).toBe("zh-TW");
  expect(reloads).toBe(2);

  expect(changeLocale("en", { storage: store, reload })).toBe(true);
  expect(store.values.get("smartex.locale")).toBe("en");
  expect(reloads).toBe(3);
});
