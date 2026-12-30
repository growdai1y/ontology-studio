const { chromium } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const dir = fs.mkdtempSync("/tmp/scale-ui-"),
  review = dir + "/review";
console.log(dir);
fs.cpSync(process.argv[2], review, {
  recursive: true,
  filter: (f) =>
    !f.endsWith(".ttl") || !path.basename(f).startsWith("project-"),
});
const server = spawn(
  "java",
  [
    "-Xmx384m",
    "-jar",
    process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
    "ui",
    "--port",
    "0",
    "--review",
    review,
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
(async () => {
  let b, p;
  try {
    const url = await new Promise((ok, no) => {
      server.once("exit", no);
      server.stdout.once("data", (s) => ok(String(s).trim()));
    });
    b = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await b.newPage({ viewport: { width: 1380, height: 860 } });
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e);
    });
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const wait = () =>
      p.waitForSelector(".projectKG[aria-busy=false] .mapNode");
    const count = () => p.locator(".mapNode").count();
    const shot = async (name) => {
      await p.waitForTimeout(200);
      await p.screenshot({ path: dir + "/" + name + ".png" });
    };
    // Exercise the ordinary project UI with the existing test data.
    await p.route("**/api/session", async (route) => {
      const response = await route.fetch();
      const session = await response.json();
      await route.fulfill({
        response,
        json: { ...session, source: "conversation" },
      });
    });
    await p.goto(url);

    if (process.argv[3]) {
      await click("데이터 가져오기");
      const t = Date.now();
      await p
        .getByLabel("KG 파일", { exact: true })
        .setInputFiles(process.argv[3]);
      await p.waitForSelector(".projectRoot", { timeout: 600000 });
      console.log("upload+render ms", Date.now() - t);
    }
    await wait();
    assert.equal(await count(), 8);
    assert.match(await p.locator(".projectBar").innerText(), /501,200/);
    await shot("root");
    await click("항목 000000-1 연결 접기");
    await wait();
    assert.equal(await count(), 7);
    await click("항목 000000-1 연결 펼치기");
    await wait();
    assert.equal(await count(), 8);
    await click("전체 구조");
    await shot("summary");
    assert.equal(await count(), 7);
    await click("주문 · 120,000개");
    await click("다음 결과");
    await p.locator(".projectMatches>button").first().click();
    await wait();
    await p.getByLabel("개체 유형").selectOption("");
    await p.getByLabel("전체 KG 검색").fill("m0");
    await click("검색");
    await p.locator(".projectMatches>button").first().click();
    await wait();
    assert.equal(await count(), 13);
    const first = await p.locator(".mapNode").nth(1).getAttribute("aria-label");
    await click("다음 연결");
    await wait();
    assert.notEqual(
      await p.locator(".mapNode").nth(1).getAttribute("aria-label"),
      first,
    );
    await click("이전");
    await wait();
    await shot("hub");
    await p.getByLabel("개체 이름").fill("인기 음료");
    await click("변경 저장");
    await p.getByText("변경 내용을 저장했습니다.").waitFor();
    await p.reload();
    await wait();
    await p.waitForSelector('[aria-label="인기 음료 · 음료"]');
    await p.setViewportSize({ width: 780, height: 900 });
    await shot("panel");
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log("Project KG UI OK");
  } catch (e) {
    console.error(e);
    if (p) {
      console.log((await p.locator("body").innerText()).slice(0, 700));
      await p.screenshot({ path: dir + "/err.png" });
    }
    process.exitCode = 1;
  } finally {
    if (b) await b.close();
    server.kill();
  }
})();
