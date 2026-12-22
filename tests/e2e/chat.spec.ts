import { expect, test } from "@playwright/test";
import { appendFileSync } from "node:fs";
const live = process.env.LIVE === "1";
test.beforeEach(async ({ page }) => {
  page.on("console", (event) =>
    appendFileSync(`${process.env.RUN_DIR}/browser.log`, `${event.type()}: ${event.text()}\n`),
  );
});
test(
  "conversation streams and survives reload",
  { tag: "@provider-smoke" },
  async ({ page }, info) => {
    await page.goto("/simulator.html");
    await expect(
      page.getByText(live ? "Fireworks" : "Local simulator", { exact: true }),
    ).toBeVisible();
    const input = page.getByRole("textbox");
    await expect(input).toBeEditable();
    await page.screenshot({ path: info.outputPath("start.png") });
    const text = live ? "Reply with only the word Tuesday." : "When is the review?";
    await input.fill(text);
    await input.press("Enter");
    const reply = page.locator("article").last().locator("p").last();
    if (!live) {
      await expect(reply).toHaveText("Message received.");
      await page.screenshot({ path: info.outputPath("stream.png") });
    }
    await expect(input).toBeEditable({ timeout: 35000 });
    await expect(reply).toHaveText(live ? /Tuesday/i : `Message received. You wrote: ${text}`);
    const answer = await reply.innerText();
    await page.reload();
    await expect(reply).toHaveText(answer);
    await expect(input).toHaveValue("");
    await page.screenshot({ path: info.outputPath("reopened.png") });
  },
);

test("failed request keeps the question available", async ({ page }, info) => {
  test.skip(live);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/simulator.html");
  const input = page.getByRole("textbox");
  await expect(input).toBeEditable();
  await page.route("**/api/turns", (route) => route.abort());
  await input.fill("What changed?");
  await input.press("Enter");
  await expect(page.getByRole("status")).toContainText("interrupted");
  await expect(input).toHaveValue("What changed?");
  await page.screenshot({ path: info.outputPath("interrupted.png") });
  await page.reload();
  await expect(page.getByRole("status")).toContainText("History unavailable");
  await expect(input).toHaveValue("What changed?");
  await page.screenshot({ path: info.outputPath("unavailable.png") });
  await page.unrouteAll();
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(input).toBeEditable();
  await expect(input).toHaveValue("What changed?");
});
