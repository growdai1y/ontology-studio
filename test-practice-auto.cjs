// Desktop conversation absent, automatic CLI route, interrupted request and explicit offline example.
const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const root = fs.mkdtempSync("/tmp/auto-practice-"),
  bin = root + "/codex";
const sample = require("./examples/practice/cafe-reference.json");
fs.writeFileSync(
  bin,
  `#!/usr/bin/env node
const fs=require("node:fs");
fs.appendFileSync(__dirname+"/requests",JSON.stringify(fs.readFileSync(0,"utf8"))+"\\n");
if(fs.existsSync(__dirname+"/fail")){console.error("401 Unauthorized");process.exit(1)}
console.log(JSON.stringify(${JSON.stringify(sample)}));
`,
  { mode: 0o700 },
);
(async () => {
  console.log(root);
  const server = spawn(
    "java",
    ["-jar", jar, "ui", "--conversation", "--port", "0", "--review", "demo"],
    {
      cwd: root,
      env: { ...process.env, ONTO_CODEX_BIN: bin },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let b, p;
  try {
    const url = (
      await require("node:readline")
        .createInterface({ input: server.stdout })
        [Symbol.asyncIterator]()
        .next()
    ).value;
    b = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const n = () =>
      fs
        .readFileSync(root + "/requests", "utf8")
        .trim()
        .split("\n").length;
    const session = async () =>
      (await p.request.get(url + "api/session")).json();
    const shot = (name) => p.screenshot({ path: root + "/" + name + ".png" });
    await p.goto(url);
    await p.locator(".practiceExample summary").click();
    await click("AI로 연습 시작");
    await p.locator(".practiceJob").waitFor();
    await click("연습 중단");
    await p.locator(".practiceExample summary").waitFor();
    await p.locator(".practiceExample summary").click();
    await click("AI로 연습 시작");
    await p.locator(".practiceJob").waitFor();
    await p.reload();
    await p.locator(".practiceJob").waitFor();
    assert.equal(await p.locator(".instruction,.handoff").count(), 0);
    assert.equal((await session()).pending, undefined);
    await p.locator(".mapNode").first().waitFor();
    assert.equal(n(), 1);
    assert.equal((await session()).source, "practice");
    assert.equal(await p.getByText("프로젝트 KG", { exact: true }).count(), 0);
    await click("다른 산출물로 시작");
    fs.writeFileSync(root + "/fail", "1");
    await p.locator(".practiceExample summary").click();
    await click("파일 먼저 보기");
    await p.locator(".docItem summary").first().click();
    await p.locator(".sources input").first().uncheck();
    await click("AI로 온톨로지 생성");
    await p.getByText("생성 중단").waitFor();
    assert.equal(n(), 2);
    assert(
      !fs
        .readFileSync(root + "/requests", "utf8")
        .trim()
        .split("\n")[1]
        .includes("REQ-001"),
    );
    await p.reload();
    await p.getByText("생성 중단").waitFor();
    await shot("error");
    assert.equal(await p.locator(".instruction,.handoff,.mapNode").count(), 0);
    await click("다시 시도");
    await p.getByText("현재 대화 연결 확인 중").waitFor();
    await p.getByText("생성 중단").waitFor();
    assert.equal(n(), 3);
    await click("미리 만든 예시 답안 보기");
    await p.locator(".mapNode").first().waitFor();
    assert.equal((await session()).source, "reference");
    assert.equal(await p.getByText("프로젝트 KG", { exact: true }).count(), 0);
    assert.equal(n(), 3);
    assert.deepEqual(errors, []);
    console.log(
      "No-copy practice, cancellation, CLI fallback, selected excerpts, refresh, retry and explicit reference OK",
    );
  } catch (e) {
    if (p) console.error((await p.locator("body").innerText()).slice(-500));
    throw e;
  } finally {
    server.kill();
    await b?.close();
  }
})();
