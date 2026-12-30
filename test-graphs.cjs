const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const cwd = fs.mkdtempSync("/tmp/studio-graph-");
const read = (f) => JSON.parse(fs.readFileSync(f));
const run = (...args) =>
  execFileSync("java", ["-jar", jar, ...args], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });
let server;
async function open(...args) {
  server = spawn("java", ["-jar", jar, "ui", "--port", "0", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve, reject) => {
    server.once("exit", (code) => reject(Error("exit " + code)));
    server.stdout.on("data", (s) => {
      if (String(s).includes("http://")) resolve(String(s).trim());
    });
  });
}
(async () => {
  let b, p;
  try {
    console.log(cwd);
    const url = await open("--conversation", "--review", "review");
    b = await chromium.launch({
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    p = await b.newPage({ viewport: { width: 780, height: 900 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    p.setDefaultTimeout(38000);
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const kg = () =>
      p
        .getByRole("button", { name: /지식 그래프/ })
        .first()
        .click();
    const shot = async (name) => {
      await p.waitForTimeout(300);
      await p.screenshot({ path: cwd + "/" + name + ".png" });
    };
    await p.goto(url);
    await p.locator(".practiceExample summary").click();
    await click("파일 먼저 보기");
    await click("미리 만든 예시 답안 보기");
    await p.waitForSelector(".mapNode");
    assert.equal(await p.locator(".mapNode").count(), 6);
    await shot("root");
    await p.getByRole("button", { name: /주문항목 하위 .*펼치기/ }).click();
    assert.equal(await p.locator(".mapNode").count(), 7);
    await p.getByRole("button", { name: /메뉴 하위 .*펼치기/ }).press("Enter");
    assert.equal(await p.locator(".mapNode").count(), 9);
    await p.getByRole("button", { name: /주문항목 하위 .*접기/ }).click();
    assert.equal(await p.locator(".mapNode").count(), 6);
    await click("전체 보기");
    for (const [selector, n] of [
      [".mapNode", 9],
      [".mapEdge", 8],
      [".mapAttr", 7],
    ])
      assert.equal(await p.locator(selector).count(), n);
    const edge = p.locator(".mapEdge text").filter({ hasText: "포함" }).first();
    await edge.click();
    assert.match(await p.locator(".proof").innerText(), /REQ-002/);
    await shot("schema");
    await p.getByLabel("관계 이름").fill("구성");
    await kg();
    assert.equal(
      await p.locator(".mapEdge").filter({ hasText: "구성" }).count(),
      2,
    );
    await p.getByTitle("실행 취소").click();
    assert.equal(
      await p.locator(".mapEdge").filter({ hasText: "포함" }).count(),
      2,
    );
    await p.locator(".mapNode").filter({ hasText: "주문 1042" }).click();
    await shot("kg");
    const receipt = p.getByLabel("그래프 시작점");
    await receipt.selectOption({ label: "주문 1044 · 최유진" });
    await p.locator(".mapNode").filter({ hasText: "콜드브루" }).waitFor();
    await shot("order");
    await click("전체 보기");
    assert.equal(await p.locator(".mapNode").count(), 96);
    assert.equal(await p.locator(".mapEdge").count(), 121);
    await shot("all");
    await click("2단계");
    await p.getByLabel("그래프 검색").fill("주문 1053");
    await p.getByLabel("그래프 검색").press("Enter");
    assert.equal(await p.getByLabel("개체 이름").inputValue(), "주문 1053");
    await receipt.selectOption({ label: "주문 1042 · 김하늘" });
    await click("검증·추론");
    await p.locator(".cafeLab, .mapEmpty [role=alert]").first().waitFor();
    await shot("rules");
    const vip = p.locator(".vipLab");
    assert.match(await vip.innerText(), /VIP 2명/);
    assert.match(await p.locator(".vipReason").innerText(), /100,000원/);
    assert.equal(await p.locator(".vipReceipt").count(), 3);
    await p.locator(".vipList button").filter({ hasText: "김세진" }).click();
    assert.match(
      await p.locator(".vipConclusion").innerText(),
      /100원 남았습니다/,
    );
    await p.getByLabel("VIP 판정 월").selectOption("2026-06");
    assert.match(await vip.innerText(), /VIP 0명/);
    assert.match(await p.locator(".vipTotal").innerText(), /4,000원/);
    await p.getByLabel("VIP 판정 월").selectOption("2026-05");
    await p.locator(".vipList button").filter({ hasText: "김하늘" }).click();
    await p.getByText("VIP 판정 규칙과 계산 방법").click();
    assert.match(await vip.innerText(), /greaterThanOrEqual/);
    await shot("vip");
    await p.locator(".vipReceipt").last().click();
    assert.equal(
      await p.getByLabel("값", { exact: true }).inputValue(),
      "77700",
    );
    await click("검증·추론");
    await p.locator(".vipLab").waitFor();
    assert.equal(await p.locator(".cafeLab .labSection.infer").count(), 0);
    assert.doesNotMatch(
      await p.locator(".cafeLab").innerText(),
      /주문메뉴|새 관계/,
    );
    assert.match(await p.locator("body").innerText(), /68개 검사 · 모두 통과/);
    await click("수량 0으로 시험");
    await p.locator(".violation").waitFor();
    await shot("violation");
    await click("원본 보기");
    assert.equal(await p.getByLabel("값", { exact: true }).inputValue(), "2");
    await p.locator(".mapNode").filter({ hasText: "주문 1042" }).click();
    await p.setViewportSize({ width: 1340, height: 820 });
    await shot("wide");
    await p.setViewportSize({ width: 760, height: 860 });
    await p.getByTitle("확대", { exact: true }).click();
    await p.getByTitle("전체 맞춤").click();
    await p.getByTitle("그래프 크게 보기").click();
    await p
      .locator(".mapAttr")
      .filter({ hasText: "수량 2" })
      .first()
      .press("Enter");
    await p.locator(".expanded").waitFor({ state: "hidden" });
    assert.equal(await p.getByLabel("값", { exact: true }).inputValue(), "2");
    await p.getByLabel("그래프 검색").fill("김하늘");
    await p.getByLabel("그래프 검색").press("Enter");
    await p.getByLabel("개체 이름").fill("윤하늘");
    assert(await p.getByLabel("가상 주문 KG 포함").isChecked());
    const review = cwd + "/review";
    const orig = read(review + "/kg.json");
    const facts = read(review + "/candidates.json").map((v) => ({
      ...v,
      selected: true,
    }));
    for (const change of [
      (g) => (g.edges[0].target = "cake1"),
      (g) => (g.values[4].value = "abc"),
      (g) => (g.nodes[0].row = 15),
      (g) => g.nodes.push(g.nodes[0]),
    ]) {
      const invalid = structuredClone(orig);
      change(invalid);
      const res = await p.request.post(url + "api/merge", {
        headers: { Origin: url.slice(0, -1) },
        data: { facts, kg: invalid },
      });
      assert.equal(res.status(), 422, await res.text());
    }
    await click("전체 저장");
    await p.waitForSelector(".modelGraph");
    await p.getByText("저장됨", { exact: true }).waitFor();
    await shot("saved");
    const file =
      review +
      "/" +
      fs.readdirSync(review).find((f) => /^edited-.*\.ttl$/.test(f));
    assert.equal(read(file + ".kg.json").nodes[0].label, "윤하늘");
    assert.equal(
      (fs.readFileSync(file, "utf8").match(/NamedIndividual/g) || []).length,
      orig.nodes.length,
    );
    server.kill();
    await p.goto(await open("--model", file));
    await kg();
    await p.locator(".mapNode").filter({ hasText: "윤하늘" }).click();
    await p.getByLabel("개체 이름").fill("이하늘");
    await click("수정 반영");
    await p.getByText("저장 전", { exact: true }).waitFor();
    await p.getByTitle("실행 취소").click();
    await p.locator(".mapNode").filter({ hasText: "윤하늘" }).waitFor();
    server.kill();
    fs.writeFileSync(
      cwd + "/documents.txt",
      "회원은 주문을 생성한다.\n푸른회원은 주문ABC를 생성한다.\n",
    );
    const data = {
      facts: [
        { row: 0, kind: "class", name: "회원" },
        { row: 0, kind: "class", name: "주문" },
        {
          row: 0,
          kind: "relation",
          subject: "회원",
          name: "생성",
          object: "주문",
        },
      ],
      kg: {
        nodes: [
          { id: "member", type: "회원", label: "푸른회원", row: 1 },
          { id: "order", type: "주문", label: "주문ABC", row: 1 },
        ],
        edges: [
          { source: "member", property: "생성", target: "order", row: 1 },
        ],
        values: [],
      },
    };
    fs.writeFileSync(cwd + "/data.json", JSON.stringify(data));
    run("prepare", "actual", "--facts", "data.json", "documents.txt");
    await p.goto(await open("--review", "actual"));
    await kg();
    assert.equal(await p.locator(".mapNode").count(), 2);
    assert.match(await p.locator(".proof").innerText(), /documents.txt/);
    assert(!(await p.locator("body").innerText()).includes("가상 주문"));
    data.kg.edges[0].row = 0;
    fs.writeFileSync(cwd + "/bad.json", JSON.stringify(data));
    assert.throws(() =>
      run("prepare", "bad", "--facts", "bad.json", "documents.txt"),
    );
    assert.deepEqual(errors, []);
    console.log(
      "Graph edits, KG source validation, typed values, undo, save, reopen and document KG OK",
    );
  } catch (e) {
    if (p) console.error((await p.locator("body").innerText()).slice(-660));
    throw e;
  } finally {
    server?.kill();
    await b?.close();
  }
})();
