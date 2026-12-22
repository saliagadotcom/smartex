import { readFileSync, statSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// The real API sets a session cookie. Never retain request bodies or cookie headers.
test.use({ trace: "off", screenshot: "off" });

test("first run recovers, initializes once and signs in again against PostgreSQL", async ({
  page,
  browser,
}, info) => {
  const file = process.env.SMARTEX_TEST_TOKEN_FILE!;
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const token = readFileSync(file, "utf8");
  const password = "synthetic owner passphrase";
  const submit = (tab: Page) => tab.getByRole("button", { name: "Set password and sign in" });
  const prepare = async (tab: Page, value: string) => {
    await expect(tab.getByLabel("Setup token")).toBeFocused();
    await tab.getByLabel("Setup token").fill(token);
    await tab.getByLabel("New password").fill(value);
    await tab.getByLabel("Confirm password").fill(value);
  };
  const tasks = page.getByRole("heading", { name: "Tasks" });
  const login = page.getByLabel("Password", { exact: true });
  const status = "**/api/auth/status";
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    status,
    async (route) => {
      await pending;
      await route.abort();
    },
    { times: 1 },
  );
  await page.goto("/setup/");
  try {
    await expect(page.getByRole("heading", { name: "Checking access" })).toBeVisible();
    await expect(page.locator("form")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText("Service unavailable")).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("offline.png") });
  await page.getByRole("button", { name: "Retry" }).click();
  const other = await browser.newPage({
    baseURL: process.env.BASE_URL,
    viewport: { width: 390, height: 844 },
  });
  try {
    await other.goto("/login");
    await expect(other).toHaveURL(/\/setup$/);
    await prepare(other, "different synthetic password");
    await prepare(page, password);
    const entries = await page.evaluate(() => history.length);
    await submit(page).click();
    await expect(tasks).toBeVisible();
    await expect(page).toHaveURL(/\/function\/tasks$/);
    expect(await page.evaluate(() => history.length)).toBe(entries);
    const conflict = other.waitForResponse("**/api/auth/setup");
    await submit(other).click();
    expect((await conflict).status()).toBe(409);
    await expect(other.getByLabel("Password", { exact: true })).toBeFocused();
    await expect(other).toHaveURL(/\/login$/);
    await expect(other.getByRole("banner")).toHaveCount(0);
    await other.getByLabel("Password", { exact: true }).fill(password);
    await other.getByRole("checkbox").check();
    await other.getByRole("button", { name: "Sign in" }).click();
    await expect(other).toHaveURL(/\/function\/tasks$/);
    await expect(other.getByRole("heading", { name: "Tasks" })).toBeVisible();
    await other.reload();
    await expect(other.getByRole("heading", { name: "Tasks" })).toBeVisible();
  } finally {
    await other.close();
  }
  await page.reload();
  await expect(tasks).toBeVisible();
  await expect(page).toHaveURL(/\/function\/tasks$/);
  await page.screenshot({ path: info.outputPath("signed-in.png") });
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.getByRole("button", { name: /SmartEx Owner/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(login).toBeFocused();
  await page.goBack();
  await expect(login).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("banner")).toHaveCount(0);
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/login$/);
  await login.fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(tasks).toBeVisible();
  await expect(page).toHaveURL(/\/function\/tasks$/);
  await page.context().clearCookies({ name: "smartex_session" });
  await page.reload();
  await expect(login).toBeFocused();
  await expect(page).toHaveURL(/\/login$/);
  await expect(tasks).toHaveCount(0);
});
