const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync("/tmp/upload156-");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const binary = path.join(root, "mock-codex");
fs.writeFileSync(
  binary,
  `#!/usr/bin/env node
const fs=require("node:fs");
const batch=JSON.parse(fs.readFileSync(0,"utf8").trim().split("\\n").at(-1));
fs.appendFileSync(__dirname+"/log",JSON.stringify(batch)+"\\n");
const facts=[],kg={nodes:[],edges:[],values:[]};
for(const {row,text} of batch){
 if(!text.startsWith("회원")) continue;
 const label=text.split(" ")[1];
 facts.push({kind:"class",name:"회원",subject:"",object:"",row});
 kg.nodes.push({id:"same",label,type:"회원",row});
}
console.log(JSON.stringify({facts,kg}));
`,
  { mode: 0o700 },
);
const server = spawn(
  "java",
  ["-jar", jar, "ui", "--review", "review", "--port", "0"],
  {
    cwd: root,
    env: { ...process.env, ONTO_CODEX_BIN: binary },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
(async () => {
  let browser, page;
  try {
    const url = (
      await require("node:readline")
        .createInterface({ input: server.stdout })
        [Symbol.asyncIterator]()
        .next()
    ).value;
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    const upload = page.getByLabel("산출물 파일");
    const giant = "가".repeat(600) + "\n";
    const large = path.join(root, "large.txt");
    fs.writeFileSync(large, giant.repeat(6000) + "회원 홍길동");
    assert(fs.statSync(large).size > 10485760);
    await upload.setInputFiles(large);
    await page.getByText(/6,?001행 선택/).waitFor();
    const generate = page.getByRole("button", {
      name: "AI로 온톨로지 생성",
    });
    assert(await generate.isEnabled());
    await page.locator(".docItem summary").click();
    await page.getByText("다음", { exact: true }).click();
    await page.getByText("101줄", { exact: true }).waitFor();
    await page.getByText("시작 화면", { exact: true }).click();
    const lines = [
      "회원 홍길동",
      ...Array(299).fill("일반 문장"),
      "회원 이순신",
      "장".repeat(49999) + "🌿" + "문".repeat(9000),
      "회원 김하늘",
    ];
    await upload.setInputFiles({
      name: "sample.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(lines.join("\n")),
    });
    await page.locator(".docItem").waitFor();
    await generate.click();
    await page.locator(".proof").waitFor();
    const batches = fs
      .readFileSync(path.join(root, "log"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert(batches.length >= 3);
    assert.equal(
      batches
        .flat()
        .map((v) => v.text)
        .join(""),
      lines.join(""),
    );
    const kg = JSON.parse(fs.readFileSync(path.join(root, "review/kg.json")));
    assert.deepEqual(
      kg.nodes.map((n) => n.row),
      [0, 300, 302],
    );
    assert.equal(new Set(kg.nodes.map((n) => n.id)).size, 3);
    const candidates = JSON.parse(
      fs.readFileSync(path.join(root, "review/candidates.json")),
    );
    assert.deepEqual(
      candidates[0].evidence.map((e) => e.location),
      ["1줄", "301줄", "303줄"],
    );
    assert.deepEqual(errors, []);
    console.log(
      "Large file, 6001 rows, paging, Unicode, mock CLI batch sizes, KG IDs, evidence OK",
      batches.map((b) => b.length),
    );
  } catch (e) {
    if (page)
      console.error((await page.locator("body").innerText()).slice(-450));
    throw e;
  } finally {
    await browser?.close();
    server.kill();
  }
})();
