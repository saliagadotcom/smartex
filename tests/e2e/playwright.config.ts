import { defineConfig } from "@playwright/test";
const dir = process.env.RUN_DIR;
if (!dir || !process.env.BASE_URL) throw new Error("Run just e2e");
export default defineConfig({
  workers: 1,
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{ext}",
  retries: 0,
  timeout: 60000,
  outputDir: `${dir}/artifacts`,
  reporter: [
    ["list"],
    ["json", { outputFile: `${dir}/summary.json` }],
    ["html", { open: "never", outputFolder: `${dir}/report` }],
  ],
  use: { baseURL: process.env.BASE_URL, trace: "retain-on-failure", screenshot: "only-on-failure" },
});
