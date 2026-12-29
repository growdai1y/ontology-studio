const { chromium } = require("playwright-core"),
  assert = require("assert"),
  fs = require("fs");
(async () => {
  let b = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const server = process.env.JAVA_PORT
    ? { address: () => ({ port: process.env.JAVA_PORT }), close() {} }
    : require("./serve.cjs")(0);
  if (!process.env.JAVA_PORT)
    await new Promise((ok) => server.on("listening", ok));
  try {
    let p = await b.newPage({ viewport: { width: 1366, height: 810 } });
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => console.log(e.message));
    p.on("dialog", (d) => {
      if (d.type() === "alert") console.log(d.message());
      return d.accept();
    });
    await p.goto("http://127.0.0.1:" + server.address().port + "/");
    await p.screenshot({ path: "/tmp/onto.png" });
    const click = (t) => p.getByText(t, { exact: true }).first().click(),
      save = () => p.locator("form .primary").click(),
      tab = (i) => p.locator("nav button").nth(i).click(),
      open = (t) => p.getByTitle(t, { exact: true }).first().click();
    async function add(name, id) {
      await p.fill("[name=name]", name);
      await p.fill("[name=local]", id);
      await save();
    }
    if (process.env.DL_TEST === "1") {
      p.setDefaultTimeout(30000);
      await tab(8);
      await click("검증 실행");
      await p.waitForSelector(".grid,[role=alert]");
      assert(
        (await p.locator(".workspace").innerText()).includes("주문 101"),
        await p.locator(".workspace").innerText(),
      );
      assert.equal(await p.locator("tbody tr").count(), 1);
      await p.screenshot({ path: "/tmp/shacl.png" });
      const rules = p.getByLabel("SHACL 규칙");
      await rules.fill(
        (await rules.inputValue()).replaceAll("sh:minCount 1", "sh:minCount 0"),
      );
      await click("검증 실행");
      await p.waitForSelector(".panel .success");
      await p.reload();
    }
    await click("산출물");
    await click("예제 분석");
    await p.waitForSelector(".reviewBody");
    assert.equal(await p.locator(".reviewBody tbody tr").count(), 11);
    await click("규칙 후보 선택");
    await p.screenshot({ path: "/tmp/generate.png" });
    await click("현재 모델에 반영");
    assert((await p.locator(".tree").innerText()).includes("회원"));
    await open("실행 취소");
    assert(!(await p.locator(".tree").innerText()).includes("회원"));
    await click("제약 추가");
    await p.selectOption(
      "[name=property]",
      "https://example.org/shop#contains",
    );
    await p.selectOption("[name=target]", "https://example.org/shop#Product");
    await save();
    assert((await p.locator("section").innerText()).includes("some"));
    await click("새 개체");
    await add("주문 102", "Order102");
    assert((await p.locator("section").innerText()).includes("주문"));
    await open("데이터 속성 값 추가");
    await p.fill("textarea", "2300");
    await p.selectOption(
      "[name=dt]",
      "http://www.w3.org/2001/XMLSchema#integer",
    );
    await save();
    await tab(1);
    await open("범위 추가");
    await p.selectOption("[name=target]", "https://example.org/shop#Product");
    await save();
    await tab(0);
    await click("하위 클래스");
    await add("신규 고객", "NewCustomer");
    await p.reload();
    const data = async () => {
      let wait = p.waitForEvent("download");
      await click("TTL 저장");
      return fs.readFileSync(await (await wait).path(), "utf8");
    };
    let text = await data();
    assert(
      text.includes(
        "NewCustomer> <http://www.w3.org/2000/01/rdf-schema#subClassOf> <https://example.org/shop#Customer>",
      ),
    );
    assert(
      text.includes(
        "Order102> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://example.org/shop#Order>",
      ),
    );
    assert(text.includes('"2300"^^'));
    const extra =
      "<https://example.org/shop#Order> <http://www.w3.org/2000/01/rdf-schema#subClassOf> [ a <http://www.w3.org/2002/07/owl#Restriction> ; <http://www.w3.org/2002/07/owl#onProperty> <https://example.org/shop#contains> ; <http://www.w3.org/2002/07/owl#someValuesFrom> <https://example.org/shop#Product> ] .";
    await p.setInputFiles("input[type=file]", {
      name: "test.ttl",
      mimeType: "text/turtle",
      buffer: Buffer.from(text + "\n" + extra),
    });
    await p.waitForSelector('header span:text("test.ttl")');
    let result = await data();
    assert.equal(
      new (require("n3").Parser)().parse(result).length,
      new (require("n3").Parser)().parse(text).length + 4,
    );
    assert(result.includes("someValuesFrom"));
    await open("실행 취소");
    await open("다시 실행");

    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 240));
    });
    async function check() {
      await p.waitForSelector(".grid, [role=alert]");
      assert.equal(
        await p.locator("[role=alert]").count(),
        0,
        await p.locator(".workspace").innerText(),
      );
    }
    await tab(5);
    await check();
    assert((await p.locator(".grid").innerText()).includes("상위 클래스"));
    await p.screenshot({ path: "/tmp/infer.png" });
    await tab(6);
    await click("질의 실행");
    await check();
    let count = await p.locator("tbody tr").count();
    await p.check("input[type=checkbox]");
    await click("질의 실행");
    await check();
    assert((await p.locator("tbody tr").count()) > count);
    await p.screenshot({ path: "/tmp/sparql.png" });
    await p.fill(".panel textarea", "ASK { ?a ?b ?c }");
    await click("질의 실행");
    await check();
    assert.equal(await p.locator("td").innerText(), "true");
    await p.fill(".panel textarea", "SELECT BAD");
    await click("질의 실행");
    await p.waitForSelector("[role=alert]");
    if (process.env.FUSEKI_TEST === "1") {
      await tab(7);
      await p
        .locator(".panel input")
        .first()
        .fill("http://localhost:31309/test");
      await p
        .locator(".panel input")
        .last()
        .fill("https://example.org/test/" + Date.now());
      await click("서버에 저장");
      await p.waitForFunction(
        () =>
          document.querySelector("[role=status]").innerText.includes("HTTP") ||
          document.querySelector("[role=status]").innerText.includes("실패"),
      );
      let status = await p.locator("[role=status]").innerText();
      console.log(status);
      assert(status.includes("완료"));
      await click("서버에서 불러오기");
      await p.waitForSelector('header span:text("Fuseki.ttl")');
      assert((await data()).includes("Order102"));
    }
    await p.setInputFiles("input[type=file]", {
      name: "example.owl",
      mimeType: "application/rdf+xml",
      buffer: Buffer.from(
        `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:owl="http://www.w3.org/2002/07/owl#"><owl:Class rdf:about="https://example.org/model#Car"/></rdf:RDF>`,
      ),
    });
    await p.waitForSelector('header span:text("example.owl")');
    assert((await data()).includes("model#Car"));
    const xmlDownload = p.waitForEvent("download");
    await open("RDF/XML 저장");
    const xmlText = fs.readFileSync(await (await xmlDownload).path(), "utf8");
    assert(xmlText.includes("model#Car"));
    await p.setInputFiles("input[type=file]", {
      name: "test.rdf",
      mimeType: "application/rdf+xml",
      buffer: Buffer.from(xmlText),
    });
    await p.waitForSelector('header span:text("test.rdf")');
    await p.setInputFiles("input[type=file]", "examples/consistency.ttl");
    await p.waitForSelector('header span:text("consistency.ttl")');
    await tab(5);
    await check();
    assert((await p.locator(".alert").innerText()).includes("1건"));
    assert((await p.locator(".workspace").innerText()).includes("계층 이행"));
    await p.screenshot({ path: "/tmp/conflict.png" });
    if (process.env.DL_TEST === "1") {
      p.setDefaultTimeout(30000);
      await p.selectOption('[aria-label="추론 엔진"]', "hermit");
      await p.waitForSelector(".alert,[role=alert]");
      assert(
        (await p.locator(".workspace").innerText()).includes(
          "온톨로지 모순 발견",
        ),
        await p.locator(".workspace").innerText(),
      );
      await click("모순 원인 분석");
      await p.waitForSelector(".explain details,[role=alert]");
      assert.equal(
        await p.locator(".explain details").count(),
        5,
        await p.locator(".workspace").innerText(),
      );
      await p.screenshot({ path: "/tmp/explain.png" });
      await click("추론 예제 열기");
      await p.waitForSelector('header span:text("hermit.ttl")');
      await tab(5);
      await p.waitForSelector(".success,[role=alert]");
      assert.equal(
        await p.locator("[role=alert]").count(),
        0,
        await p.locator(".workspace").innerText(),
      );
      assert(
        (await p.locator(".warning").innerText()).includes(
          "고객이면서 상품인 항목",
        ),
      );
      const rows = await p.locator("tbody tr").allTextContents();
      assert(rows.some((r) => r.includes("홍길동") && r.includes("우수고객")));
      assert(!rows.some((r) => r.includes("김민지") && r.includes("우수고객")));
      assert(
        rows.some(
          (r) => r.includes("주문 서비스") && r.includes("인증 서비스"),
        ),
      );
      await click("모순 원인 분석");
      await p.waitForSelector(".explain details,[role=alert]");
      assert.equal(
        await p.locator(".explain details").count(),
        3,
        await p.locator(".workspace").innerText(),
      );
      await p.screenshot({ path: "/tmp/dl.png" });
      await tab(6);
      await p.fill(
        ".panel textarea",
        "ASK { <https://example.org/shop#Hong> a <https://example.org/shop#VIP> }",
      );
      await click("질의 실행");
      await check();
      assert.equal(await p.locator("td").innerText(), "false");
      await p.check("input[type=checkbox]");
      await click("질의 실행");
      await check();
      assert.equal(await p.locator("td").innerText(), "true");
      console.log("HermiT OK");
    }
    await p.setInputFiles("header input[type=file]", "examples/root.ttl");
    await p.waitForSelector(".doc");
    await p.setInputFiles(".file input", "examples/sales.ttl");
    await p.waitForSelector(".doc:nth-of-type(3)");
    assert(await p.getByText("현재 모델에 병합").isDisabled());
    await p.setInputFiles(".file input", "examples/core.ttl");
    await p.waitForSelector(".workspace button.primary:enabled");
    await p.screenshot({ path: "/tmp/imports.png" });
    await click("현재 모델에 병합");
    let merged = await data();
    assert(
      merged.includes("거래") &&
        merged.includes("주문") &&
        !merged.includes("#imports"),
    );
    await open("실행 취소");
    assert((await data()).includes("#imports"));
    console.log("OK");
  } finally {
    server.close();
    await b.close();
  }
})();
