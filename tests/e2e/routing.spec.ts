import { expect, test, type Page } from "@playwright/test";

// Independent oracle from ARTEX ab27718 sidebar-items.ts. These are inert shell
// destinations, not product implementations or authorization boundaries.
const routes = [
  ["/dashboard", "Dashboard"],
  ["/chat", "Chat"],
  ["/function/tasks", "Tasks"],
  ["/function/findings", "Findings"],
  ["/function/assets", "Assets"],
  ["/function/sync", "Asset Sync"],
  ["/function/workspace", "Workspace"],
  ["/function/traffic", "Traffic"],
  ["/function/browser", "Browser"],
  ["/function/commands", "Tool Execution"],
  ["/function/llm-records", "LLM Recording"],
  ["/system/llm", "LLM"],
  ["/system/agents", "Agent"],
  ["/system/skills", "Skill"],
  ["/system/tools", "Tools"],
  ["/system/mcp", "MCP"],
  ["/system/intercept", "Interception Rules"],
  ["/system/intercept/assets", "Asset Interception"],
  ["/system/intercept/approvals", "Approval Records"],
  ["/system/notify", "Notifications"],
  ["/system/chat-bridge", "Chat bot"],
  ["/system/logs", "Logs"],
  ["/system/settings", "System Settings"],
] as const;

async function script(page: Page, initiallySignedIn = true) {
  let signedIn = initiallySignedIn;
  const session = { _tag: "SignedIn", displayName: "Synthetic Owner" };
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: signedIn ? session : { _tag: "SignedOut" } }),
  );
  await page.route("**/api/auth/login", (route) => {
    signedIn = true;
    return route.fulfill({ json: session });
  });
  await page.route("**/api/auth/logout", (route) => {
    signedIn = false;
    return route.fulfill({ status: 204 });
  });
}

async function navigation(page: Page, phone: boolean) {
  if (phone) {
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    return page.getByRole("dialog", { name: "Navigation" });
  }
  return page.getByRole("complementary", { name: "Navigation" });
}

async function current(page: Page, path: string, label: string) {
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(
    page.getByRole("heading", { name: label === "Logs" ? "System logs" : label, exact: true }),
  ).toBeVisible();
}

for (const phone of [false, true]) {
  const size = phone ? "phone" : "desktop";
  test.describe(size, () => {
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 } });

    test("all pinned direct paths survive reload with exactly one active link", async ({
      page,
    }) => {
      await script(page);
      for (const [path, label] of routes) {
        await page.goto(path);
        await current(page, path, label);
        await page.reload();
        await current(page, path, label);
        const nav = await navigation(page, phone);
        await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
        await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
        await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
          "href",
          path,
        );
        if (phone) await page.keyboard.press("Escape");
      }
    });

    test("entry replaces access, selected links push, search and Back/Forward agree", async ({
      page,
    }) => {
      await script(page);
      for (const entry of ["/", "/login", "/setup", "/login/", "/setup/"]) {
        await page.goto(entry);
        await current(page, "/function/tasks", "Tasks");
      }
      await page.reload();
      await current(page, "/function/tasks", "Tasks");
      const nav = await navigation(page, phone);
      await expect(nav.getByRole("link", { name: "Tasks", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const entries = await page.evaluate(() => history.length);
      await nav.getByRole("link", { name: "Tasks", exact: true }).click();
      if (phone) await expect(nav).toBeHidden();
      expect(await page.evaluate(() => history.length)).toBe(entries);
      const selected = await navigation(page, phone);
      await selected.getByRole("link", { name: "Dashboard", exact: true }).click();
      if (phone) await expect(selected).toBeHidden();
      await current(page, "/dashboard", "Dashboard");
      await page.goBack();
      await current(page, "/function/tasks", "Tasks");
      await page.goForward();
      await current(page, "/dashboard", "Dashboard");
      const active = await navigation(page, phone);
      await expect(active.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      if (phone) await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await page.getByRole("combobox").fill("Asset Interception");
      await page.getByRole("combobox").press("Enter");
      await current(page, "/system/intercept/assets", "Asset Interception");
      await page.reload();
      await current(page, "/system/intercept/assets", "Asset Interception");
      await page.goto("/system/logs/");
      await current(page, "/system/logs/", "Logs");
    });

    test("unknown path is standalone and home replaces it, including translated reload", async ({
      page,
    }) => {
      await script(page);
      await page.goto("/dashboard");
      await current(page, "/dashboard", "Dashboard");
      await page.goto("/no-such-page?synthetic=1");
      await expect(page).toHaveURL(/\/no-such-page\?synthetic=1$/);
      await expect(
        page.getByRole("heading", { name: "Page not found.", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("The page you are looking for could not be found.", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("banner")).toHaveCount(0);
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Page not found.", exact: true }),
      ).toBeVisible();
      const home = page.getByRole("link", { name: "Go back home" });
      await expect(home).toHaveAttribute("href", "/function/tasks");
      await expect(home).toHaveAttribute("data-variant", "outline");
      await home.click();
      await current(page, "/function/tasks", "Tasks");
      await page.goBack();
      await current(page, "/dashboard", "Dashboard");
      await page.goForward();
      await current(page, "/function/tasks", "Tasks");
      await page.evaluate(() => localStorage.setItem("smartex.locale", "fr"));
      await page.goto("/autre-page-inconnue");
      await expect(
        page.getByRole("heading", { name: "Page introuvable.", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("La page que vous recherchez est introuvable.", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Retour à l’accueil" })).toBeVisible();
    });

    test("signed-out direct paths and Back canonicalize login without protected content", async ({
      page,
    }) => {
      await script(page, false);
      for (const path of [
        "/",
        "/system/logs",
        "/unknown",
        "/login?synthetic=1",
        "/login/",
        "/setup/",
      ]) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
        await expect(page.getByRole("banner")).toHaveCount(0);
      }
      await page.getByLabel("Password", { exact: true }).fill("synthetic-only");
      await page.getByRole("checkbox").check();
      const entries = await page.evaluate(() => history.length);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await current(page, "/function/tasks", "Tasks");
      expect(await page.evaluate(() => history.length)).toBe(entries);
      let nav = await navigation(page, phone);
      await nav.getByRole("link", { name: "Dashboard", exact: true }).click();
      await current(page, "/dashboard", "Dashboard");
      nav = await navigation(page, phone);
      await nav.getByRole("button", { name: /Synthetic Owner/ }).click();
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await expect(page).toHaveURL(/\/login$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
      await expect(page.getByRole("banner")).toHaveCount(0);
      await page.goForward();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("banner")).toHaveCount(0);
      await page.reload();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
    });
  });
}
