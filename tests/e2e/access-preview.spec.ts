import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/access-preview*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/src/access/preview.tsx"></script>`,
    }),
  );
});

test("setup focuses the invalid field before allowing a scripted sign-in", async ({ page }) => {
  await page.goto("/access-preview#setup");
  await page.getByLabel("Setup token").fill("synthetic");
  const password = page.getByLabel("New password");
  const confirmation = page.getByLabel("Confirm password");
  await password.fill("short");
  await confirmation.fill("short");
  const submit = page.getByRole("button", { name: "Set password and sign in" });
  await submit.click();
  await expect(password).toBeFocused();
  await password.fill("synthetic-only");
  await submit.click();
  await expect(confirmation).toBeFocused();
  await confirmation.fill("synthetic-only");
  await submit.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByLabel("Setup token")).toHaveCount(0);
});
