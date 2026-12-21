import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/ui-preview*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>UI preview</title></head><body><div id="root"></div><script type="module" src="/src/ui/preview.tsx"></script></body></html>`,
    }),
  );
});

test("first-run frame keeps the form reachable across the branding breakpoint", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ui-preview#offline");
  await expect(page.getByRole("alert")).toHaveText("Service unavailable");
  await page.screenshot({ path: info.outputPath("offline.png") });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByLabel("Setup token")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("New password")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Confirm password")).toBeFocused();
  await expect(page.getByRole("button")).toBeDisabled();
  for (const width of [1280, 1024, 1023, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 420 : width === 1280 ? 900 : 844 });
    const brand = page.getByRole("complementary");
    if (width >= 1024) {
      await expect(brand).toBeVisible();
      expect((await brand.boundingBox())!.width).toBeCloseTo(width / 3, 1);
    } else await expect(brand).toBeHidden();
    expect((await page.getByLabel("Setup token").boundingBox())!.width).toBe(
      Math.min(width - 64, 448),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole("button").scrollIntoViewIfNeeded();
    await expect(page.getByRole("button")).toBeInViewport();
    if (width === 390 || width === 1280)
      await page.screenshot({ path: info.outputPath(`setup-${width}.png`) });
  }
});

test("keyboard controls toggle the checkbox and return focus from the dialog", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ui-preview#login");
  await expect(page.getByLabel("Password")).toBeFocused();
  await page.screenshot({ path: info.outputPath("login.png") });
  await page.keyboard.press("Tab");
  const checkbox = page.getByRole("checkbox");
  await expect(checkbox).toBeFocused();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await page.keyboard.press("Tab");
  const trigger = page.getByRole("button", { name: "Terms of Use" });
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Terms of Use" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("terms.png"), animations: "disabled" });
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});
