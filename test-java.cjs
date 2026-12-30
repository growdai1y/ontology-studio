const { chromium } = require("playwright-core"),
  { spawn, execFileSync } = require("node:child_process"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const jar = process.env.ONTO_JAR || "java/launcher/target/ontology.jar";
const tmp = fs.mkdtempSync("/tmp/ontology-"),
  review = tmp + "/review";
const inputs = ["examples/requirements.txt", "examples/dictionary.csv"];
const run = (...args) =>
  execFileSync("java", ["-jar", jar, ...args], {
    encoding: "utf8",
    stdio: "pipe",
  });
let server;
async function open(...args) {
  server = spawn("java", ["-jar", jar, "ui", "--port", "0", ...args], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve, reject) => {
    server.once("exit", (code) => reject(Error("exit " + code)));
    server.stdout.on("data", (line) => {
      if (String(line).includes("http://")) resolve(String(line).trim());
    });
  });
}
(async () => {
  let browser, p;
  try {
    const url = await open("--review", review);
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await browser.newPage({ viewport: { width: 760, height: 940 } });
    p.setDefaultTimeout(18000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.goto(url);
    await p.waitForSelector(".practiceExample summary");
    await p.screenshot({ path: "/tmp/onto-wait.png" });
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const post = async (data) =>
      p.request.post(url + "api/save", {
        data,
        headers: { Origin: url.slice(0, -1) },
      });
    assert.equal((await post({ text: "<urn:x> a <urn:y> ." })).status(), 422);
    assert.equal(await p.locator("nav,.reviewBody").count(), 0);
    assert.equal(
      JSON.parse(
        run("prepare", review, "--facts", "examples/ai-facts.json", ...inputs),
      ).candidates,
      11,
    );
    await p.waitForSelector(".proof");
    assert((await p.locator(".proof").innerText()).includes("REQ-001"));
    await p.screenshot({ path: "/tmp/onto-review.png" });
    await p.getByRole("button", { name: /지식 그래프/ }).click();
    await p.waitForSelector(".mapEmpty");
    await click("검토표");
    await click("선택 해제");
    assert(await p.getByText("모델 확인").isDisabled());
    assert(await p.getByText("선택 저장").isDisabled());
    const facts = JSON.parse(fs.readFileSync(review + "/candidates.json"));
    assert(facts.every((v) => v.evidence.every((e) => e.origin === "AI")));
    assert.equal(
      (
        await post({ facts: [...facts, { ...facts[0], selected: true }] })
      ).status(),
      422,
    );
    await p.getByLabel("1행 선택", { exact: true }).check();
    await p.locator(".proof .editFields input").first().fill("서점회원");
    await p.getByLabel("4행 선택", { exact: true }).check();
    await click("모델 확인");
    await p.waitForSelector(".modelGraph");
    await p.screenshot({ path: "/tmp/onto-model.png" });
    await click("검토 폴더에 저장");
    await p.getByText("저장됨", { exact: true }).waitFor({ state: "attached" });
    const file =
      review +
      "/" +
      fs.readdirSync(review).find((f) => /^edited-.*\.ttl$/.test(f));
    const ttl = fs.readFileSync(file, "utf8");
    assert(
      ttl.includes("서점회원") &&
        ttl.includes("사용자 수정") &&
        !ttl.includes('"회원"@ko') &&
        !ttl.includes("출판사"),
    );
    assert(
      !fs.readFileSync(review + "/draft.ttl", "utf8").includes("서점회원"),
    );
    server.kill();
    const reopen = await open("--model", file);
    await p.goto(reopen);
    await p.waitForSelector(".modelGraph");
    assert((await p.locator(".modelGraph").innerText()).includes("서점회원"));
    await click("모델 수정");
    await p.locator(".proof .editFields input").first().fill("정회원");
    await click("수정 반영");
    await p.getByTitle("실행 취소").click();
    assert((await p.locator(".modelGraph").innerText()).includes("서점회원"));
    await p.getByTitle("다시 실행").click();
    assert((await p.locator(".modelGraph").innerText()).includes("정회원"));
    assert.deepEqual(errors, []);
    server.kill();
    run("prepare", tmp + "/input", ...inputs);
    assert.deepEqual(fs.readdirSync(tmp + "/input"), ["snippets.json"]);
    assert.throws(() =>
      run("export", tmp + "/input", tmp + "/empty.ttl", "C1"),
    );
    assert.throws(() =>
      run("ui", "--review", review, "--model", "examples/hermit.ttl"),
    );
    run("export", review, tmp + "/approved.ttl", "C1");
    assert(!fs.readFileSync(tmp + "/approved.ttl", "utf8").includes("출판사"));
    console.log(
      "Java panel, AI-only review, edits, save, resume and export OK",
    );
  } catch (e) {
    if (p) console.error((await p.locator("body").innerText()).slice(-600));
    throw e;
  } finally {
    server?.kill();
    await browser?.close();
  }
})();
