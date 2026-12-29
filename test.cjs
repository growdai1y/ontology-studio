const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { Parser } = require("n3");

(async () => {
  const server = require("./serve.cjs")(0);
  await new Promise((ok) => server.on("listening", ok));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const p = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    const errors = [];
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    await p.goto("http://127.0.0.1:" + server.address().port + "/");
    await p.evaluate(() =>
      localStorage.setItem(
        "owl-editor-v2",
        JSON.stringify({
          title: "legacy",
          q: "<urn:old> a <http://www.w3.org/2002/07/owl#Class> .",
        }),
      ),
    );
    await p.reload();
    await p
      .getByLabel("산출물 파일")
      .setInputFiles(["examples/requirements.txt", "examples/dictionary.csv"]);
    const ai = p.getByRole("button", { name: /Codex로 .*생성/ });
    await ai.waitFor();
    assert.equal(await p.locator("nav,.reviewBody").count(), 0);
    let response = { facts: [] };
    await p.route("**/api/files/ai", async (route) => {
      const { records } = JSON.parse(route.request().postData());
      assert(records[0].includes("온라인 서점"));
      await route.fulfill({ json: response });
    });
    await ai.click();
    await p.waitForSelector("[role=alert]");
    assert.equal(await p.locator("nav,.reviewBody").count(), 0);
    response = {
      facts: [
        { row: 0, kind: "class", name: "회원" },
        {
          row: 3,
          kind: "relation",
          name: "작성",
          subject: "회원",
          object: "구매 신청",
        },
        { row: 5, kind: "subclass", subject: "우수 회원", object: "회원" },
        {
          row: 7,
          kind: "relation",
          name: "삭제",
          subject: "관리자",
          object: "재고",
        },
        { row: 2, kind: "class", name: "근거없음" },
      ],
    };
    await ai.click();
    await p.waitForSelector(".mapNode");
    await click("검토표");
    assert.equal(await p.locator("tbody tr").count(), 3);

    await p.locator(".proof .editFields input").first().fill("서점회원");
    await click("모델 확인");
    await p.waitForSelector(".modelGraph");
    assert((await p.locator(".modelGraph").innerText()).includes("서점회원"));
    assert(
      !/새 파일|클래스 추가|새 개체|열기/.test(
        await p.locator("body").innerText(),
      ),
    );
    const data = async (title) => {
      const wait = p.waitForEvent("download");
      await click(title);
      return fs.readFileSync(await (await wait).path(), "utf8");
    };
    const ttl = await data("TTL 저장");
    assert(
      ttl.includes("사용자 수정") &&
        !ttl.includes('"회원"@ko') &&
        !ttl.includes("출간일"),
    );
    assert(new Parser().parse(ttl).length > 0);
    assert((await data("RDF/XML")).includes("서점회원"));
    await click("모델 수정");
    await click("AI 원안 복원");
    await click("수정 반영");
    assert(!(await data("TTL 저장")).includes("서점회원"));
    await p.getByTitle("실행 취소").click();
    assert.equal(await data("TTL 저장"), ttl);
    await click("추론");
    await p.waitForSelector(".workspace .panel:nth-child(2)");
    assert.equal(await p.getByText("추론 예제 열기").count(), 0);
    await click("SPARQL");
    await p.getByLabel("SPARQL 질의").fill("ASK { ?a ?b ?c }");
    await click("질의 실행");
    await p.waitForSelector("td");
    assert.equal(await p.locator("td").innerText(), "true");
    await click("Fuseki");
    assert.equal(await p.getByText("서버에서 불러오기").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "AI-only generation, review, model revision and validation tools OK",
    );
  } finally {
    server.close();
    await browser?.close();
  }
})();
