import { expect, test, type Page } from "@playwright/test";

const PREVIEW = "/shell-preview";

test.beforeEach(async ({ context }) => {
  await context.route("**/shell-preview*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shell preview</title></head><body><div id="root"></div><script type="module" src="/src/shell/preview.tsx"></script></body></html>`,
    }),
  );
});

function sidebar(page: Page) {
  return page.getByRole("complementary", { name: "Navigation" });
}

function drawer(page: Page) {
  return page.getByRole("dialog", { name: "Navigation" });
}

function toggle(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: "Toggle navigation" });
}

async function openDesktop(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(PREVIEW);
}

test("desktop first visit keeps the floating sidebar, header and active destination", async ({
  page,
}, info) => {
  await openDesktop(page);
  const nav = sidebar(page);
  await expect(nav).toBeVisible();
  expect((await nav.boundingBox())!.width).toBe(272);
  expect((await page.locator('[data-slot="shell-card"]').boundingBox())!.width).toBe(256);
  await expect(nav.getByText("SmartEx", { exact: true })).toBeVisible();
  await expect(nav.getByText("All engagements")).toBeVisible();
  await expect(nav.getByRole("button", { name: "Overview" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  const header = page.getByRole("banner");
  expect((await header.boundingBox())!.height).toBe(48);
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(header.getByRole("separator")).toBeVisible();
  await expect(header.getByRole("button", { name: "Search" })).toBeVisible();
  await expect(nav.getByRole("button", { name: /Demo user/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
  await page.screenshot({ path: info.outputPath("shell-1280.png") });
});

test("collapse follows the shortcut, skips editing fields and lasts seven days", async ({
  context,
  page,
}, info) => {
  await openDesktop(page);
  const nav = sidebar(page);
  const field = page.getByLabel("Shortcut negative control");

  await field.fill("draft");
  await field.press("ControlOrMeta+b");
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).click();

  // Repeated, composing and already-handled key events must not collapse it.
  await page.evaluate(() => {
    const options = { key: "b", ctrlKey: true, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent("keydown", { ...options, repeat: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { ...options, isComposing: true }));
    window.addEventListener("keydown", (event) => event.preventDefault(), {
      once: true,
      capture: true,
    });
    document.body.dispatchEvent(new KeyboardEvent("keydown", options));
  });
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 900 });
  await other.goto(PREVIEW);
  await expect(toggle(other)).toHaveAttribute("aria-expanded", "true");

  await page.keyboard.press("ControlOrMeta+b");
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
  await expect(nav).toBeVisible();
  expect((await nav.boundingBox())!.width).toBe(64);
  expect((await page.locator('[data-slot="shell-card"]').boundingBox())!.width).toBe(48);
  await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(nav.getByText("Dashboard", { exact: true })).toBeHidden();
  await page.screenshot({ path: info.outputPath("collapsed-1280.png") });

  const cookie = (await context.cookies()).find((item) => item.name === "sidebar_state");
  expect(cookie?.value).toBe("false");
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 6 * 24 * 60 * 60);

  await expect(toggle(other)).toHaveAttribute("aria-expanded", "true");
  await other.reload();
  await expect(toggle(other)).toHaveAttribute("aria-expanded", "false");

  await page.reload();
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
  expect((await sidebar(page).boundingBox())!.width).toBe(64);
});

test("groups fold independently of the icon rail and stay closed after reload", async ({
  page,
}) => {
  await openDesktop(page);
  const nav = sidebar(page);
  const group = nav.getByRole("button", { name: "Engagements" });
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: "Tasks" })).toBeHidden();

  await page.keyboard.press("ControlOrMeta+b");
  await expect(nav.getByRole("link", { name: "Tasks" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Engagements" })).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+b");
  await expect(nav.getByRole("link", { name: "Tasks" })).toBeHidden();
  await page.reload();
  await expect(sidebar(page).getByRole("link", { name: "Tasks" })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("shell_closed_groups"))).toContain(
    "Engagements",
  );
});

test("phone drawer opens over the page and survives a width round trip", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PREVIEW);
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
  await expect(drawer(page)).toBeHidden();
  await expect(sidebar(page)).toBeHidden();

  await toggle(page).click();
  const panel = drawer(page);
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.width).toBe(288);
  await expect(panel.getByRole("link", { name: "Dashboard" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath("drawer-390.png"), animations: "disabled" });
  await expect(panel.getByRole("button", { name: /Demo user/ })).toBeInViewport();
  await panel.getByRole("navigation").evaluate((nav) => {
    nav.scrollTop = nav.scrollHeight;
  });
  await expect(panel.getByRole("button", { name: /Demo user/ })).toBeInViewport();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toggle(page)).toBeFocused();

  await toggle(page).click();
  await expect(panel).toBeVisible();
  await page.mouse.click(350, 400);
  await expect(panel).toBeHidden();

  await toggle(page).click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(panel).toBeHidden();
  await expect(sidebar(page)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeVisible();

  await page.reload();
  await expect(drawer(page)).toBeHidden();
  const cookie = (await page.context().cookies()).find((item) => item.name === "sidebar_state");
  expect(cookie?.value ?? "true").toBe("true");
});

test("the drawer takes over below 48rem", async ({ page }) => {
  await page.setViewportSize({ width: 767, height: 900 });
  await page.goto(PREVIEW);
  await expect(sidebar(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(767);
  await toggle(page).click();
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();

  await page.setViewportSize({ width: 768, height: 900 });
  await expect(sidebar(page)).toBeVisible();
  expect((await sidebar(page).boundingBox())!.width).toBe(272);
  await expect(drawer(page)).toBeHidden();
});

test("destination search keeps keyboard selection, empty results and focus", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${PREVIEW}#disabled`);
  const trigger = page.getByRole("banner").getByRole("button", { name: "Search" });
  const dialog = page.getByRole("dialog", { name: "Search destinations" });

  await page.getByLabel("Shortcut negative control").focus();
  await page.keyboard.press("ControlOrMeta+j");
  await expect(dialog).toBeHidden();

  await page.getByRole("heading", { name: "Dashboard", level: 1 }).click();
  await page.keyboard.press("ControlOrMeta+j");
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();
  await page.screenshot({ path: info.outputPath("search-1280.png"), animations: "disabled" });

  await input.fill("asset");
  await expect(dialog.getByRole("option")).toHaveCount(2);
  await expect(dialog.getByRole("option", { name: /Asset Interception/ })).toHaveCount(0);
  await expect(dialog.getByRole("option", { name: /Asset Sync/ })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await input.press("ArrowDown");
  await expect(dialog.getByRole("option", { name: /Asset Sync/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await input.press("ArrowUp");
  await expect(dialog.getByRole("option", { name: /Assets/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await input.fill("zzz");
  await expect(dialog.getByRole("status")).toHaveText(/No destinations match/);
  await input.press("Enter");
  await expect(dialog).toBeVisible();

  await input.fill("task");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await input.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/destination=tasks/);
  await expect(sidebar(page).getByRole("link", { name: "Tasks" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("navigation keeps the active destination across refresh and history", async ({ page }) => {
  await openDesktop(page);
  const nav = sidebar(page);
  await nav.getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/destination=tasks/);
  await expect(nav.getByRole("link", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(nav.getByRole("link", { name: "Chat", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.reload();
  await expect(sidebar(page).getByRole("link", { name: "Chat", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goBack();
  await expect(sidebar(page).getByRole("link", { name: "Tasks" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goForward();
  await expect(sidebar(page).getByRole("link", { name: "Chat", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await toggle(page).click();
  await drawer(page).getByRole("link", { name: "Findings" }).click();
  await expect(drawer(page)).toBeHidden();
  await expect(page).toHaveURL(/destination=findings/);
});

test("preferences open beside the sidebar and Escape returns focus to the profile", async ({
  page,
}, info) => {
  await openDesktop(page);
  const nav = sidebar(page);
  const profile = nav.getByRole("button", { name: /Demo user/ });
  await profile.click();
  const menu = page.getByRole("dialog", { name: "Account menu" });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await menu.getByRole("button", { name: "Preferences" }).click();
  const preferences = page.getByRole("dialog", { name: "Preferences" });
  await expect(preferences).toBeVisible();
  await expect(preferences).toBeFocused();
  const box = (await preferences.boundingBox())!;
  const card = (await page.locator('[data-slot="shell-card"]').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(card.x + card.width);
  await page.screenshot({
    path: info.outputPath("preferences-1280.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(preferences).toBeHidden();
  await expect(profile).toBeFocused();

  await profile.click();
  await menu.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("status")).toHaveText(/Sign-out requested/);

  await page.setViewportSize({ width: 390, height: 844 });
  await toggle(page).click();
  const panel = drawer(page);
  const phoneProfile = panel.getByRole("button", { name: /Demo user/ });
  await phoneProfile.click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("button", {
      name: "Preferences",
    })
    .click();
  const phonePreferences = page.getByRole("dialog", { name: "Preferences" });
  await expect(phonePreferences).toBeVisible();
  const phoneBox = (await phonePreferences.boundingBox())!;
  expect(phoneBox.x).toBeGreaterThanOrEqual(0);
  expect(phoneBox.x + phoneBox.width).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: info.outputPath("preferences-390.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(phonePreferences).toBeHidden();
  await expect(phoneProfile).toBeFocused();
  await expect(panel).toBeVisible();
});

test("off-canvas collapse hides the sidebar and opens it over the page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${PREVIEW}#offcanvas`);
  await expect(sidebar(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+b");
  await expect(sidebar(page)).toBeHidden();
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
  await toggle(page).click();
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
});
