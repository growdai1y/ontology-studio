// Exercise the desktop graph with real Chromium wheel events and no modifiers.
const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/tmp/studio-wheel-");
const review = path.join(root, "review");
fs.cpSync("examples/cafe-review", review, { recursive: true });
const server = spawn(
  "java",
  [
    "-jar",
    process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
    "ui",
    "--review",
    review,
    "--port",
    "0",
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
(async () => {
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      server.once("exit", (code) => reject(Error("Studio exited " + code)));
      server.stdout.once("data", (data) => resolve(String(data).trim()));
    });
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 920 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.text().includes("passive event listener")) errors.push(m.text());
    });
    // Exercise the ordinary project UI with the existing test data.
    await page.route("**/api/session", async (route) => {
      const response = await route.fetch();
      const session = await response.json();
      await route.fulfill({
        response,
        json: { ...session, source: "conversation" },
      });
    });
    await page.goto(url);
    const canvas = page.locator("svg.networkCanvas:visible");
    const camera = () =>
      canvas.evaluate((el) => {
        const m = el.querySelector(":scope > g").getCTM();
        return [m.a, m.e, m.f];
      });
    async function check(name) {
      await canvas.waitFor();
      await page.waitForTimeout(250);
      const rect = await canvas.boundingBox();
      const x = Math.round(rect.x + rect.width * 0.33),
        y = Math.round(rect.y + rect.height * 0.46);
      await page.mouse.move(x, y);
      const [k, tx, ty] = await camera();
      async function wheel(delta, before) {
        await page.mouse.wheel(0, delta);
        await page.waitForFunction(
          (old) =>
            Math.abs(
              document.querySelector("svg.networkCanvas > g").getCTM().a - old,
            ) > 1e-6,
          before,
          { timeout: 4000 },
        );
        const [z, a, b] = await camera();
        assert(delta < 0 ? z > before : z < before);
        assert(Math.abs(((x - rect.x - tx) * z) / k + a - (x - rect.x)) < 0.1);
        assert(Math.abs(((y - rect.y - ty) * z) / k + b - (y - rect.y)) < 0.1);
        return z;
      }
      const larger = await wheel(-100, k);
      const smaller = await wheel(100, larger);
      assert(Math.abs(k - smaller) < 1e-5);
      await canvas.dispatchEvent("pointerdown", {
        buttons: 1,
        clientX: x,
        clientY: y,
      });
      await canvas.dispatchEvent("wheel", {
        buttons: 1,
        deltaY: -100,
        clientX: x,
        clientY: y,
      });
      await canvas.dispatchEvent("pointerup");
      await page.mouse.move(5, 5);
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(100);
      assert.equal((await camera())[0], smaller);
      await page.getByTitle("전체 맞춤", { exact: true }).click();
      console.log(name, "OK", k, larger, smaller);
    }
    await check("ontology");
    await page
      .getByRole("button", { name: /지식 그래프/ })
      .first()
      .click();
    await check("KG");
    await page
      .getByRole("button", { name: "데이터 가져오기", exact: true })
      .first()
      .click();

    await page
      .getByLabel("KG 파일", { exact: true })
      .setInputFiles("examples/practice/cafe-kg.json");
    await page.waitForSelector(".projectKG[aria-busy=false] .mapNode");
    await check("project KG");
    await page.getByRole("button", { name: "전체 구조", exact: true }).click();
    await check("project overview");
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
  }
})();
