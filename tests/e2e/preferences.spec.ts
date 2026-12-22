import { expect, test, type Page, type Route } from "@playwright/test";

// Every access outcome in this file is a scripted HTTP response. The application
// runs the generated `AccessApi` client unchanged; nothing is stubbed inside it.

const signedIn = { _tag: "SignedIn", displayName: "SmartEx" } as const;
const signedOut = { _tag: "SignedOut" } as const;
const setupRequired = { _tag: "SetupRequired" } as const;

type Reply = { readonly status: number; readonly body?: unknown };

type Access = {
  readonly status?: () => Reply;
  readonly setup?: (body: unknown) => Reply;
  readonly login?: (body: unknown) => Reply;
  readonly logout?: () => Reply;
};

function reply(route: Route, response: Reply) {
  return route.fulfill({
    status: response.status,
    ...(response.body === undefined
      ? {}
      : { contentType: "application/json", body: JSON.stringify(response.body) }),
  });
}

async function script(page: Page, access: Access = {}) {
  await page.route("**/api/auth/status", (route) =>
    reply(route, access.status?.() ?? { status: 200, body: signedIn }),
  );
  await page.route("**/api/auth/setup", (route) =>
    reply(route, access.setup?.(route.request().postDataJSON()) ?? { status: 201, body: signedIn }),
  );
  await page.route("**/api/auth/login", (route) =>
    reply(route, access.login?.(route.request().postDataJSON()) ?? { status: 200, body: signedIn }),
  );
  await page.route("**/api/auth/logout", (route) =>
    reply(route, access.logout?.() ?? { status: 204 }),
  );
}

function sidebar(page: Page) {
  return page.getByRole("complementary", { name: "Navigation" });
}

function drawer(page: Page) {
  return page.getByRole("dialog", { name: "Navigation" });
}

async function openPreferences(page: Page) {
  const nav = sidebar(page);
  await nav.getByRole("button", { name: /SmartEx/ }).click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("button", { name: /Préférences|Preferences/ })
    .click();
  return page.getByRole("dialog", { name: /Préférences|Preferences/ });
}

test("navigation density and preference sizing match the reviewed layouts", async ({ page }) => {
  await script(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/system/logs");
  const nav = sidebar(page);
  const context = nav.getByRole("button", { name: /All companies/ });
  await context.click();
  const current = page.getByRole("dialog", { name: "All companies" }).getByRole("button");
  await expect(current).toHaveAttribute("aria-current", "true");
  await current.click();
  await expect(context).toBeFocused();
  await page.mouse.move(600, 50);
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  // Compare the icon column without platform-specific text rasterization.
  await expect(page).toHaveScreenshot("navigation.png", {
    clip: { x: 17, y: 52, width: 32, height: 830 },
    mask: [nav.getByRole("navigation").getByRole("button")],
  });
  await toggle.click();
  await expect(nav).toHaveScreenshot("rail.png", { maxDiffPixels: 150 });
  await toggle.click();
  const panel = await openPreferences(page);
  await expect(panel.getByRole("combobox", { name: "Language" })).toBeFocused();
  await expect(panel.getByRole("combobox").first()).toHaveCSS("height", "28px");
  await expect(panel.getByRole("radio").first()).toHaveCSS("height", "28px");
  await panel.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Français" }).click();
  await expect(page.getByRole("heading", { name: "Journaux système" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("banner").getByRole("button").first().click();
  await expect(drawer(page)).toBeVisible();
  await expect(page).toHaveScreenshot("drawer.png", {
    clip: { x: 8, y: 48, width: 32, height: 796 },
    mask: [drawer(page).getByRole("navigation").getByRole("button")],
  });
});

test("saved appearance and language reach the document before the app module runs", async ({
  page,
}, info) => {
  await script(page);
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("smartex.locale", "fr"));
  await page.context().addCookies(
    [
      ["theme_mode", "dark"],
      ["theme_preset", "neon"],
      ["content_layout", "centered"],
      ["sidebar_variant", "inset"],
    ].map(([name, value]) => ({
      name: name!,
      value: value!,
      url: test.info().project.use.baseURL!,
    })),
  );
  // Hold the application module back, so only the inline head script can have
  // painted the document. If the module owned the first paint, these fail.
  await page.route("**/src/main.tsx*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue();
  });

  const navigation = page.goto("/", { waitUntil: "commit" });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme-mode", "dark", { timeout: 1500 });
  await expect(html).toHaveAttribute("data-theme-preset", "neon", { timeout: 1500 });
  await expect(html).toHaveAttribute("data-content-layout", "centered", { timeout: 1500 });
  await expect(html).toHaveAttribute("data-sidebar-variant", "inset", { timeout: 1500 });
  await expect(html).toHaveAttribute("lang", "fr", { timeout: 1500 });
  await expect(html).toHaveClass(/dark/, { timeout: 1500 });

  await navigation;
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("heading", { name: "Tâches" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Vue d'ensemble" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("french-dark-1280.png"), animations: "disabled" });
});

test("preferences change the shell from its own popover and survive reload", async ({
  page,
}, info) => {
  await script(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();

  const panel = await openPreferences(page);
  await expect(panel).toBeVisible();
  // One popover: the shell's. The fields must not open a second one.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: "Preferences" })).toBeVisible();

  await panel.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(panel).toBeVisible();

  await panel.getByRole("combobox", { name: "Theme Preset" }).click();
  await page.getByRole("option", { name: "Neon" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "neon");

  await panel.getByRole("radio", { name: "Centered" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-content-layout", "centered");
  const main = page.locator("main");
  expect((await main.boundingBox())!.width).toBe(896);

  await panel.getByRole("radio", { name: "Scroll" }).click();
  await expect(page.getByRole("banner")).toHaveCSS("position", "relative");

  await panel.getByRole("radio", { name: "Inset" }).click();
  await expect(page.locator('[data-slot="shell-content-card"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath("preferences-1280.png"), animations: "disabled" });

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "neon");
  await expect(page.locator("html")).toHaveAttribute("data-content-layout", "centered");
  await expect(page.locator("html")).toHaveAttribute("data-navbar-style", "scroll");
  await expect(page.locator("html")).toHaveAttribute("data-sidebar-variant", "inset");
  await expect(page.getByRole("banner")).toHaveCSS("position", "relative");
  await expect(page.locator('[data-slot="shell-content-card"]')).toBeVisible();

  const reopened = await openPreferences(page);
  await reopened.getByRole("button", { name: "Restore Defaults" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "default");
  await expect(page.locator("html")).toHaveAttribute("data-content-layout", "full-width");
  await expect(page.locator("html")).toHaveAttribute("data-navbar-style", "sticky");
  await expect(page.locator("html")).toHaveAttribute("data-sidebar-variant", "floating");
  await expect(page.locator('[data-slot="shell-content-card"]')).toHaveCount(0);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "light");
  await expect(page.locator("html")).toHaveAttribute("data-content-layout", "full-width");
  await expect(page.getByRole("banner")).toHaveCSS("position", "sticky");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("a language change reloads this tab, persists, and leaves a clean profile in English", async ({
  page,
  browser,
}, info) => {
  await script(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const sibling = await page.context().newPage();
  await script(sibling);
  await sibling.goto("/");
  await expect(sibling.getByRole("heading", { name: "Tasks" })).toBeVisible();
  const panel = await openPreferences(page);
  await panel.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Français" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { name: "Tâches" })).toBeVisible();
  await expect(sibling.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await sibling.reload();
  await expect(sibling.getByRole("heading", { name: "Tâches" })).toBeVisible();
  await sibling.close();
  await expect(page.getByRole("button", { name: "Vue d'ensemble" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: "Rechercher" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("french-1280.png"), animations: "disabled" });

  const menu = sidebar(page).getByRole("button", { name: /SmartEx/ });
  await menu.click();
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
  await page.getByRole("button", { name: "Préférences" }).click();
  const french = page.getByRole("dialog", { name: "Préférences" });
  await expect(french.getByRole("combobox", { name: "Langue" })).toBeVisible();
  await french.getByRole("button", { name: "Restaurer les valeurs par défaut" }).click();
  // Restoring appearance leaves the language alone.
  await expect(page.getByRole("heading", { name: "Tâches" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { name: "Tâches" })).toBeVisible();

  const clean = await browser.newContext();
  try {
    const fresh = await clean.newPage();
    await script(fresh);
    await fresh.goto("/");
    await expect(fresh.locator("html")).toHaveAttribute("lang", "en");
    await expect(fresh.getByRole("heading", { name: "Tasks" })).toBeVisible();
  } finally {
    await clean.close();
  }
});

test("the phone drawer hosts the same preferences and keeps navigation", async ({ page }, info) => {
  await script(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const toggle = page.getByRole("banner").getByRole("button", { name: "Toggle navigation" });
  await expect(page.getByRole("complementary", { name: "Navigation" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("shell-390.png"), animations: "disabled" });

  await toggle.click();
  const navigation = drawer(page);
  await expect(navigation).toBeVisible();
  const profile = navigation.getByRole("button", { name: /SmartEx/ });
  await profile.click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("button", { name: "Preferences" })
    .click();
  const panel = page.getByRole("dialog", { name: "Preferences" });
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await panel.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: info.outputPath("preferences-390.png"), animations: "disabled" });

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(profile).toBeFocused();
  await expect(navigation).toBeVisible();

  await navigation.getByRole("link", { name: "Tasks" }).click();
  await expect(navigation).toBeHidden();
  await expect(page).toHaveURL((url) => url.pathname === "/function/tasks");
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.setViewportSize({ width: 767, height: 900 });
  await expect(sidebar(page)).toBeHidden();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(sidebar(page)).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: "Tasks" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer(page)).toBeHidden();
});

test("blocked storage keeps the signed-in session and navigation working", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await script(page);
  await page.addInitScript(() => {
    Object.defineProperty(Document.prototype, "cookie", {
      configurable: true,
      get: () => "",
      set: () => {
        throw new Error("cookies blocked");
      },
    });
    Storage.prototype.setItem = () => {
      throw new Error("storage blocked");
    };
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();

  const panel = await openPreferences(page);
  await panel.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(panel).toBeVisible();
  await panel.getByRole("combobox", { name: "Theme Preset" }).click();
  await page.getByRole("option", { name: "Tangerine" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "tangerine");
  await page.keyboard.press("Escape");

  await sidebar(page).getByRole("link", { name: "Findings" }).click();
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/function/findings");

  // A denied language write still reloads the tab; the choice falls back to the
  // browser language instead of breaking the page.
  const reopened = await openPreferences(page);
  await reopened.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Français" }).click();
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await sidebar(page).getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("sign-out returns to sign-in, Back never restores the shell, and a lost reply stays local", async ({
  page,
}, info) => {
  await script(page, { logout: () => ({ status: 204 }) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const nav = sidebar(page);
  // Tasks is already selected; choose another page to create a Back entry.
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await nav.getByRole("button", { name: /SmartEx/ }).click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(sidebar(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => url.pathname === "/login");

  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tasks" })).toHaveCount(0);
  await expect(sidebar(page)).toHaveCount(0);

  // Sign in again, then lose the sign-out reply: the browser still exits and
  // says the server did not confirm it.
  await page.getByLabel("Password").fill("synthetic-only");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await page.route("**/api/auth/logout", (route) => route.abort());
  await sidebar(page)
    .getByRole("button", { name: /SmartEx/ })
    .click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Signed out in this browser. The server did not confirm the sign-out.",
  );
  await expect(sidebar(page)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("local-exit-1280.png") });
});

test("scripted setup and rejected sign-in drive the generated client", async ({ page }, info) => {
  let setupBody: unknown;
  await script(page, {
    status: () => ({ status: 200, body: setupRequired }),
    setup: (body) => {
      setupBody = body;
      return { status: 201, body: signedIn };
    },
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page).toHaveURL((url) => url.pathname === "/setup");
  await expect(page.getByRole("heading", { name: "Set initial password" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("setup-1280.png") });
  await page.getByLabel("Setup token").fill("  synthetic-token  ");
  await page.getByLabel("New password").fill("synthetic-only");
  await page.getByLabel("Confirm password").fill("synthetic-only");
  await page.getByRole("button", { name: "Set password and sign in" }).click();
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/function/tasks");
  expect(setupBody).toEqual({ token: "synthetic-token", password: "synthetic-only" });

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await script(page, {
    status: () => ({ status: 200, body: signedOut }),
    login: () => ({ status: 401, body: { _tag: "SignInRejected" } }),
  });
  await page.goto("/login");
  await expect(page.getByLabel("Password")).toBeFocused();
  await page.getByLabel("Password").fill("synthetic-only");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Sign-in failed. Check the password and try again.")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
  await page.screenshot({ path: info.outputPath("login-rejected-1280.png") });

  await page.route("**/api/auth/login", (route) => reply(route, { status: 200, body: signedIn }));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/function/tasks");
});
