const { chromium } = require("playwright-core"),
  fs = require("fs"),
  { spawn, execFileSync } = require("child_process"),
  assert = require("assert/strict");
const tmp = fs.mkdtempSync("/tmp/studio-project-"),
  dir = tmp + "/review",
  jar = process.env.ONTO_JAR || "java/launcher/target/ontology.jar";
console.log(tmp);
execFileSync("java", [
  "-jar",
  jar,
  "prepare",
  dir,
  "--facts",
  "examples/ai-facts.json",
  "examples/requirements.txt",
  "examples/dictionary.csv",
]);
const server = spawn(
  "java",
  ["-jar", jar, "ui", ...(process.env.STUDIO_MODE ? [process.env.STUDIO_MODE] : []), "--review", dir, "--port", "0"],
  { stdio: ["ignore", "pipe", "inherit"] },
);
(async () => {
  let b, p;
  try {
    const url = await new Promise((ok, no) => {
      server.once("exit", no);
      server.stdout.once("data", (d) => ok(String(d).trim()));
    });
    b = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await b.newPage({ viewport: { width: 1380, height: 900 } });
    p.setDefaultTimeout(60000);
    p.on("pageerror", (e) => console.log("error", e));
    p.on("dialog", (d) => d.accept());
    p.on("response", async (r) => {
      if (!r.ok()) console.log(r.url(), r.status(), await r.text());
    });
    let click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    let shot = async (name) => {
      await p.mouse.move(0,0);
      await p.evaluate(()=>document.fonts.ready);
      await p.screenshot({path:tmp+"/"+name+".png",animations:"disabled",caret:"hide"});
    };
    await p.goto(url);
    await click("데이터 가져오기");
    await p
      .getByLabel("데이터 파일", { exact: true })
      .setInputFiles([
        {
          name: "도서.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(
            "도서ID,도서명,가격\n001,책 한 권,10000\n002,다른 책,5000",
          ),
        },
      ]);
    await p.getByText("가져올 데이터 미리보기").waitFor();
    await shot("map");
    await click("가져오기");
    await p.waitForSelector(".projectKG[aria-busy=false] .projectRoot");
    await shot("graph");
    await click("로컬 Fuseki");
    await click("조회");
    await p.waitForSelector(".projectRows");
    await shot("view");
    assert.equal(await p.locator(".projectRows tbody tr").count(), 8);
    await click("검증·추론");
    await p.getByRole("button",{name:"전체 검증"}).waitFor();
    await shot("rules");
    await click("전체 검증");
    await p.waitForSelector(".checkSuccess");
    await shot("check");
    await p.reload();
    await p.waitForSelector(".projectRoot");
    console.log(
      "CSV import, graph, Fuseki view, full validation and reopen OK",
    );
  } catch (e) {
    console.error(e);
    if (p) {
      console.log((await p.locator("body").innerText()).slice(-750));
      await p.screenshot({ path: tmp + "/failed.png" });
    }
    process.exitCode = 1;
  } finally {
    await b?.close();
    server.kill();
  }
})();
