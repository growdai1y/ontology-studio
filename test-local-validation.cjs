// Run with a disposable desktop Studio URL opened on examples/cafe-review.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
(async () => {
  const url = new URL(process.argv[2]);
  assert.equal(url.hostname, "127.0.0.1");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    const click = (text) => page.getByText(text, { exact: true }).click();
    const shot = (name) =>
      process.env.SCREENSHOTS &&
      page.screenshot({
        path: path.join(process.env.SCREENSHOTS, name + ".png"),
      });
    await page.goto(url.href);
    const project = page.getByRole("button", {
      name: "프로젝트 KG",
      exact: true,
    });
    assert.equal(await project.count(), 0);
    await click("로컬 Fuseki");
    assert.equal(await page.getByText("검토표", { exact: true }).count(), 0);
    const counts = page.locator(".storageCounts");
    await counts
      .filter({ hasText: "개념 9개 · 개체 96개 · 트리플 947개" })
      .waitFor();
    assert.equal(await page.locator(".storageGuide .labSection").count(), 3);
    assert.equal(await page.locator(".storageAdvanced[open]").count(), 0);
    const kg = page.getByLabel("가상 주문 KG 포함");
    await kg.uncheck();
    await counts.filter({ hasText: "111개" }).waitFor();
    await kg.check();
    await counts.filter({ hasText: "947개" }).waitFor();
    await page.locator(".storageAdvanced summary").click();
    assert(await page.getByLabel("명명 그래프 IRI").isVisible());
    await page.reload();
    await click("모델 확인");
    await page.locator(".modelGraph .mapTabs").waitFor();
    assert.equal(await project.count(), 0);
    await click("로컬 검증");
    await click("검증본 생성");
    await page.getByText(/매니페스트 SHA-256/).waitFor({ timeout: 120000 });
    await shot("validation");
    await click("데이터 조회");
    const panel = page.getByLabel("Fuseki 트리플 목록");
    await panel.waitFor({ timeout: 100000 });
    assert.equal(await panel.locator("tbody tr").count(), 20);
    await click("다음");
    await click("이전");
    await panel.locator("tbody tr button").first().click();
    await click("주어 필터 해제");
    const search = panel.getByLabel("트리플 검색");
    await panel.getByLabel("검색 범위").selectOption("s");
    await search.fill("결제");
    assert((await panel.locator("tbody tr").count()) > 0);
    await panel.getByLabel("검색 범위").selectOption("");
    await search.fill("rdfs:label");
    await shot("triples");
    await click("전체 IRI 표시");
    assert(
      (await panel.innerText()).includes(
        "http://www.w3.org/2000/01/rdf-schema#label",
      ),
    );
    await click("축약 표시");
    await click("저장 구조");
    await shot("guide");
    await click("검증·저장");
    assert((await page.locator("body").innerText()).includes("검증본 /"));
    assert.deepEqual(errors, []);
    console.log(
      "Release, triple browsing, paging, grouping, Korean label search and IRI details OK",
    );
  } finally {
    await browser.close();
  }
})();
