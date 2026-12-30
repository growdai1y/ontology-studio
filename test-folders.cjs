const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync("/tmp/studio-folder-");
function write(relative, text) {
  const dest = path.join(root, relative);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
}
for (let i = 0; i < 12; i++)
  write(
    "업무/부서" + i + "/설계/요구사항.TXT",
    "회원은 주문을 생성한다.\n회원은 메뉴를 조회한다.",
  );
write("업무/설명.md", "주문은 상품을 포함한다.");
write("업무/제외.jpg", "skip");
write("업무/손상.pdf", "not a pdf");
write("업무/빈.txt", "");
write("업무/~$작업.docx", "temporary");
write("추가/용어사전.csv", "용어명,정의\n회원,주문 고객");
write("대량/A.txt", "회원은 주문을 생성한다.\n".repeat(2600));
write("대량/B.txt", "고객은 상품을 구매한다.\n".repeat(2600));
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const proc = spawn(
  "java",
  ["-jar", jar, "ui", ...(process.env.STUDIO_MODE ? [process.env.STUDIO_MODE] : []), "--review", path.join(root, "review"), "--port", "0"],
  { cwd: root, stdio: ["ignore", "pipe", "inherit"] },
);
(async () => {
  let browser;
  try {
    const url = (
      await require("node:readline")
        .createInterface({ input: proc.stdout })
        [Symbol.asyncIterator]()
        .next()
    ).value;
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 970 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const shot = async (name) =>
      process.env.SCREENSHOTS &&
      page.screenshot({
        path: path.join(process.env.SCREENSHOTS, name + ".png"),
      });
    await page.goto(url);
    await page.getByText("폴더 선택", { exact: true }).waitFor();
    await shot("folder-start");
    const folder = page.getByLabel("산출물 폴더", { exact: true });
    assert.equal(await folder.getAttribute("webkitdirectory"), "");
    const add = async (name) => folder.setInputFiles(path.join(root, name));
    await add("업무");
    await page.getByText(/문서 13개 추가/).waitFor();
    assert.equal(await page.locator(".docItem").count(), 13);
    await page.locator(".uploadReport summary").click();
    assert.match(await page.locator(".uploadReport").innerText(), /4개 건너뜀/);
    await shot("folder-list");
    await page
      .getByLabel("업무/부서1/설계/요구사항.TXT 전체 선택", { exact: true })
      .uncheck();
    await add("추가");
    await page.locator(".docItem").nth(13).waitFor();
    assert.equal(await page.locator(".docToggle:checked").count(), 13);
    await add("추가");
    await page.getByText(/문서 0개 추가/).waitFor();
    assert.equal(await page.locator(".docItem").count(), 14);
    await add("대량");
    await page.getByLabel("대량/B.txt 전체 선택").waitFor();
    assert(
      await page
        .getByRole("button", { name: "AI로 온톨로지 생성", exact: true })
        .isEnabled(),
    );
    await page.getByLabel("대량/A.txt 전체 선택").uncheck();
    await page.getByLabel("대량/B.txt 전체 선택").uncheck();
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/assistant"),
    );
    await click(process.env.STUDIO_MODE ? "AI로 온톨로지 생성" : "현재 대화에서 생성");
    const data = await (await response).json();
    assert(data.input, JSON.stringify(data));
    const records = JSON.parse(
      fs.readFileSync(path.resolve(root, data.input, "snippets.json"), "utf8"),
    );
    assert.equal(new Set(records.map((x) => x.file)).size, 13);
    assert(records.some((x) => x.file === "업무/부서11/설계/요구사항.TXT"));
    assert(
      !records.some(
        (x) => x.file.includes("부서1/") || x.file.startsWith("대량/"),
      ),
    );
    const facts = records
      .filter((r) => r.text === "회원은 주문을 생성한다.")
      .map(({ row }) => ({
        row,
        kind: "relation",
        subject: "회원",
        name: "생성",
        object: "주문",
      }));
    assert.equal(facts.length, 11);
    write("facts.json", JSON.stringify({ facts }));
    require("node:child_process").execFileSync(
      "java",
      [
        "-jar",
        jar,
        "complete",
        data.review,
        "--input",
        path.join(data.input, "rows.json"),
        "--facts",
        "facts.json",
      ],
      { cwd: root },
    );
    const review = JSON.parse(
      fs.readFileSync(
        path.resolve(root, data.review, "candidates.json"),
        "utf8",
      ),
    );
    assert.equal(
      new Set(review.flatMap((c) => c.evidence.map((e) => e.file))).size,
      11,
    );
    await page.locator(".proof").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Nested folder, 10+ files, same filenames, invalid files, add, duplicate, 5200 rows, handoff OK",
    );
  } finally {
    await browser?.close();
    proc.kill();
  }
})();
