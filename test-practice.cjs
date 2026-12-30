// Exercise the installed UI and subprocess protocol without credentials or network access.
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync("/tmp/practice-"),
  bin = root + "/codex";
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const sample = require("./examples/practice/cafe-reference.json");
fs.writeFileSync(
  bin,
  `#!/usr/bin/env node
const fs=require("fs");
const request=fs.readFileSync(0,"utf8");
if(!process.argv.includes("--output-schema")||!process.argv.includes("read-only"))process.exit(3);
fs.writeFileSync(__dirname+"/request",request);
if(request.includes("AUTH-TEST")){console.error("401 Unauthorized");process.exit(1)}
console.log(JSON.stringify(${JSON.stringify(sample)}));
`,
  { mode: 0o700 },
);
(async () => {
  const server = spawn(
    "java",
    ["-jar", jar, "ui", "--port", "0", "--review", "cafe"],
    {
      env: { ...process.env, ONTO_CODEX_BIN: bin },
      cwd: root,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let browser, p;
  try {
    const url = await new Promise((resolve, reject) => {
      server.once("exit", (code) => reject(Error("exit " + code)));
      server.stdout.on("data", (s) => {
        if (String(s).includes("http://")) resolve(String(s).trim());
      });
    });
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await browser.newPage({ viewport: { width: 800, height: 930 } });
    const errors = [];
    p.setDefaultTimeout(20000);
    p.on("dialog", (d) => d.accept());
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const shot = (t) => p.screenshot({ path: "/tmp/studio-" + t + ".png" });
    await p.waitForSelector(".practiceExample summary");
    assert((await p.title()).includes("Ontology Studio"));
    await shot("start");
    await p.locator(".practiceExample summary").click();
    await click("파일 먼저 보기");
    await p.waitForSelector(".designBox");
    assert.equal(await p.locator(".docItem").count(), 3);
    assert(!fs.existsSync(root + "/request"));
    await p.locator("summary").first().click();
    await shot("practice");
    await click("AI로 온톨로지 생성");
    await p.waitForSelector(".proof");
    await click("전체 보기");
    assert.equal(await p.locator(".mapNode").count(), 9);
    assert.equal(await p.locator(".mapEdge").count(), 8);
    assert.equal(await p.locator(".mapAttr").count(), 7);
    assert(
      !fs
        .readFileSync(root + "/request", "utf8")
        .includes("요구사항정의서.txt"),
    );
    assert(
      fs.readFileSync(root + "/request", "utf8").includes("자료형=dateTime"),
    );
    await p.locator(".mapEdge text").filter({ hasText: "포함" }).click();
    await p
      .getByText(/REQ-002/)
      .first()
      .waitFor();
    await shot("review");
    const ttl = fs.readFileSync(root + "/cafe/draft.ttl", "utf8");
    assert(ttl.includes("Codex AI") && !ttl.includes("삭제"));
    await click("다른 산출물로 시작");
    await p.locator(".practiceExample summary").click();
    await click("파일 먼저 보기");
    await click("미리 만든 예시 답안 보기");
    await p.waitForSelector(".proof");
    await click("전체 보기");
    assert.equal(await p.locator(".mapNode").count(), 9);
    assert.equal(await p.locator(".mapEdge").count(), 8);
    assert.equal(await p.locator(".mapAttr").count(), 7);
    const session = async () =>
      (await p.request.get(url + "api/session")).json();
    const ref = await session();
    assert.equal(ref.source, "reference");
    assert(
      fs
        .readFileSync(root + "/" + ref.folder + "/draft.ttl", "utf8")
        .includes("Codex 예시"),
    );
    await click("다른 산출물로 시작");
    const upload = p.getByLabel("산출물 파일");
    await upload.setInputFiles({
      name: "a.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("AUTH-TEST 회원은 주문을 생성한다.\n보내지마세요"),
    });
    await p.locator("summary").first().click();
    await p.locator(".sources input").last().uncheck();
    await upload.setInputFiles({
      name: "b.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("도서관은 도서를 대출한다."),
    });
    await p.locator(".docItem").nth(1).waitFor();
    assert.equal(await p.locator(".sources input:checked").count(), 2);
    await click("AI로 온톨로지 생성");
    await p.waitForSelector("[role=alert]");
    assert(
      !fs.readFileSync(root + "/request", "utf8").includes("보내지마세요"),
    );
    assert.equal(await p.locator(".proof").count(), 0);
    const handoffResponse = p.waitForResponse((r) =>
      r.url().endsWith("api/assistant"),
    );
    await click("현재 대화에서 이어가기");
    const { input, review } = await (await handoffResponse).json();
    assert(
      !fs
        .readFileSync(root + "/" + input + "/snippets.json", "utf8")
        .includes("보내지마세요"),
    );
    fs.writeFileSync(
      root + "/facts.json",
      JSON.stringify({
        facts: [
          {
            row: 1,
            kind: "relation",
            subject: "도서관",
            name: "대출",
            object: "도서",
          },
        ],
      }),
    );
    execFileSync(
      "java",
      [
        "-jar",
        jar,
        "complete",
        review,
        "--input",
        input + "/rows.json",
        "--facts",
        "facts.json",
      ],
      { cwd: root },
    );
    await p.waitForSelector(".proof");
    assert((await p.locator(".proof").innerText()).includes("도서관"));
    assert.deepEqual(errors, []);
    console.log(
      "Practice, Codex protocol, review, reference, upload privacy and conversation completion OK",
    );
  } catch (e) {
    if (p) console.error((await p.locator("body").innerText()).slice(-850));
    throw e;
  } finally {
    server.kill();
    await browser?.close();
  }
})();
