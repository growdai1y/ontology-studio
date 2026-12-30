// Run with ONTO_INTERACTIVE=1 to let the calling Codex turn supply the actual proposal.
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const interactive = !!process.env.ONTO_INTERACTIVE;
const cwd = fs.mkdtempSync("/tmp/ontology-conversation-");
const server = spawn(
  "java",
  ["-jar", jar, "ui", "--conversation", "--review", "result", "--port", "0"],
  { cwd, env: { ...process.env, ONTO_CODEX_BIN: "/missing/codex" } },
);
const lines = require("node:readline")
  .createInterface({ input: server.stdout })
  [Symbol.asyncIterator]();
const run = (...args) =>
  execFileSync("java", ["-jar", jar, ...args], { cwd, encoding: "utf8" });
(async () => {
  let browser, listener;
  try {
    const url = (await lines.next()).value;
    assert(url.startsWith("http://127.0.0.1:"));
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const p = await browser.newPage({ viewport: { width: 800, height: 1020 } });
    p.on("dialog", (d) => d.accept());
    const click = (s) => p.getByText(s, { exact: true }).first().click();
    await p.goto(url);
    await p.getByText("AI · 현재 대화").waitFor();
    listener = spawn(
      "java",
      ["-jar", jar, "listen", "--port", new URL(url).port],
      { cwd, stdio: ["ignore", "pipe", "inherit"] },
    );
    const requests = require("node:readline")
      .createInterface({ input: listener.stdout })
      [Symbol.asyncIterator]();
    await p.screenshot({ path: cwd + "/start.png" });
    assert(!fs.existsSync(cwd + "/result"));
    await p.locator(".practiceExample summary").click();
    await click("AI로 연습 시작");
    await p.locator(".practiceJob").waitFor();
    const { ontology_request: req } = JSON.parse((await requests.next()).value);
    assert.equal(req.review, "result");
    const excerpts = JSON.parse(
      fs.readFileSync(cwd + "/" + req.input + "/snippets.json"),
    );
    assert.equal(excerpts.length, 27);
    await p.reload();
    await p.getByText("현재 대화에서 분석 중").waitFor();
    assert.equal(await p.locator(".instruction,.handoff").count(), 0);
    assert(!(await p.locator("body").innerText()).includes("복사"));
    await p.screenshot({ path: cwd + "/generating.png" });
    const blocked = await p.request.post(url + "api/assistant", {
      headers: { Origin: url.slice(0, -1) },
      data: {},
    });
    assert.equal(blocked.status(), 422);
    assert.equal(
      (
        await p.request.post(url + "api/new", {
          headers: { Origin: "https://example.org" },
          data: {},
        })
      ).status(),
      403,
    );
    console.log(JSON.stringify({ cwd, ...req }));
    if (!interactive) {
      const facts =
        require("./examples/practice/cafe-reference.json").facts.map((f) => ({
          ...f,
          row: excerpts[f.row].row,
        }));
      fs.writeFileSync(
        cwd + "/" + req.input + "/ai.json",
        JSON.stringify({ facts }),
      );
      run(
        "complete",
        req.review,
        "--input",
        req.input + "/rows.json",
        "--facts",
        req.input + "/ai.json",
      );
    }
    await p.waitForSelector(".proof", {
      timeout: interactive ? 420000 : 30000,
    });
    await click("전체 보기");
    assert.equal(await p.locator(".mapNode").count(), 9);
    assert.equal(await p.locator(".mapEdge").count(), 8);
    assert.equal(await p.locator(".mapAttr").count(), 7);
    await p.locator(".mapEdge text").filter({ hasText: "포함" }).click();
    await p
      .getByText(/REQ-002/)
      .first()
      .waitFor();
    await p.screenshot({ path: cwd + "/review.png" });

    await click("모델 확인");
    await click("검토 폴더에 저장");
    await p.getByText("저장됨", { exact: true }).waitFor({ state: "attached" });
    const saved = fs
      .readdirSync(cwd + "/result")
      .find((f) => /^edited-.*\.ttl$/.test(f));
    assert(saved && fs.existsSync(cwd + "/result/" + saved + ".json"));
    const ttl = fs.readFileSync(cwd + "/result/" + saved, "utf8");
    assert(
      !ttl.includes("NamedIndividual") &&
        !ttl.includes("삭제") &&
        !ttl.includes("Codex 예시") &&
        ttl.includes("주문항목"),
    );
    console.log("Conversation, refresh, review and save OK", saved);
  } finally {
    listener?.kill();
    server.kill();
    await browser?.close();
  }
})();
