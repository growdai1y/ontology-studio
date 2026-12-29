const { chromium } = require("playwright-core"),
  { spawn, execFileSync } = require("node:child_process"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const jar = process.env.ONTO_JAR || "java/launcher/target/ontology.jar";
const review = fs.mkdtempSync("/tmp/ontology-") + "/review";
(async () => {
  const run = (...args) =>
    execFileSync("java", ["-jar", jar, ...args], { encoding: "utf8" });
  assert.equal(
    JSON.parse(
      run(
        "prepare",
        review,
        "examples/requirements.txt",
        "examples/dictionary.csv",
      ),
    ).candidates,
    11,
  );
  run("export", review, review + "/approved.ttl", "C1");
  const server = spawn(
    "java",
    ["-jar", jar, "ui", "--port", "0", "--review", review],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser, p;
  try {
    const url = await new Promise((resolve, reject) => {
      server.once("exit", (code) => reject(Error("exit " + code)));
      server.stdout.on("data", (line) => {
        if (String(line).includes("http://")) resolve(String(line).trim());
      });
    });
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(20000);
    p.on("dialog", (d) => {
      console.log(d.message());
      return d.accept();
    });
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(url);
    await p.getByLabel("1행 선택", { exact: true }).check();
    await p.locator(".proof input").first().fill("서점회원");
    const apply = p.getByText("현재 모델에 반영", { exact: true });
    await p
      .waitForSelector(".apply button.primary:enabled", { timeout: 6500 })
      .catch(() => {});
    await p.screenshot({ path: "/tmp/v6-review.png" });
    await apply.click();
    await p.getByText("검토 폴더에 저장", { exact: true }).click();
    await p.waitForTimeout(800);
    const filename = fs
      .readdirSync(review)
      .find((f) => f.startsWith("edited-"));
    const ttl = fs.readFileSync(review + "/" + filename, "utf8");
    assert(ttl.includes("서점회원") && !ttl.includes("출판물"));
    assert(
      !fs.readFileSync(review + "/draft.ttl", "utf8").includes("서점회원"),
    );
    console.log("Java editor OK");
  } catch (e) {
    if (p) console.error((await p.locator("body").innerText()).slice(-650));
    throw e;
  } finally {
    server.kill();
    await browser?.close();
  }
})();
