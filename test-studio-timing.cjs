// Requires Java 21 and Chromium. The fixture substitutes only the conversation's proposal.
// Run with node test-studio-timing.cjs after building the Studio JAR.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn, execFile } = require("node:child_process");
const { createInterface } = require("node:readline");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright-core");
const fixture = require("./examples/practice/cafe-reference.json");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "studio-timing-"));
const marker = path.join(cwd, "codex-called");
const bin = path.join(cwd, "codex");
fs.writeFileSync(bin, '#!/bin/sh\necho called >> "$CLI_MARKER"\nexit 1\n', {
  mode: 0o700,
});
const env = { ...process.env, ONTO_CODEX_BIN: bin, CLI_MARKER: marker };
const java = async (...args) =>
  (
    await promisify(execFile)("java", ["-jar", jar, ...args], {
      cwd,
      env,
      timeout: 90000,
    })
  ).stdout;
const read = (...parts) =>
  JSON.parse(fs.readFileSync(path.join(cwd, ...parts), "utf8"));
const noCLI = () =>
  assert(!fs.existsSync(marker), "Unexpected Codex CLI execution");
const handoffs = () =>
  fs
    .readdirSync(cwd)
    .filter((name) => name.includes("-input-"))
    .sort();

(async () => {
  console.log("Studio timing test:", cwd);
  const server = spawn(
    "java",
    ["-jar", jar, "ui", "--claude", "--review", "first", "--port", "0"],
    { cwd, env, stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser;
  try {
    const { value: url } = await createInterface({ input: server.stdout })
      [Symbol.asyncIterator]()
      .next();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      locale: "ko-KR",
    });
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => {
      if (dialog.type() !== "confirm") errors.push(dialog.message());
      return dialog.accept();
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const home = button("AI 없이 기능 테스트");
    const session = async () => {
      const response = await page.request.get(url + "api/session");
      assert.equal(response.status(), 200);
      return response.json();
    };
    async function stage(mode, expected) {
      let state;
      const end = Date.now() + 15000;
      do {
        state = await session();
        if (
          state.timing?.stage === expected ||
          state.timing?.stage === "failed"
        )
          break;
        await delay(120);
      } while (Date.now() < end);
      assert.equal(state.timing?.stage, expected, JSON.stringify(state.timing));
      assert.equal(state.timing.mode, mode);
      return state;
    }
    async function review(mode) {
      await page.locator(".mapNode").first().waitFor();
      await page
        .locator("header")
        .getByText("처리 시간", { exact: true })
        .waitFor();
      const state = await stage(mode, "done");
      const report = button("처리 시간");
      await report.click();
      assert.equal(await report.getAttribute("aria-expanded"), "true");
      const details = page.locator("header .runTimes");
      await details
        .getByText(
          {
            test: "기능 테스트 · 예시 답안",
            ai: "AI 분석",
            reuse: "이전 AI 초안 재사용",
          }[mode],
          { exact: true },
        )
        .waitFor();
      await details.getByText("Java 검증", { exact: true }).waitFor();
      await details.getByText("그래프 자료 준비", { exact: true }).waitFor();
      assert.equal(
        await details.getByText("AI 결과 대기", { exact: true }).count(),
        mode === "ai" ? 1 : 0,
      );
      assert(
        await details.evaluate((el) => {
          const { left, bottom } = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(left + 25, bottom - 14));
        }),
        "Time report must be visible past the header",
      );
      assert.equal(state.facts.length, fixture.facts.length);
      assert.equal(path.basename(state.title), state.title);
      const timing = read(state.title, "studio-timing.json");
      assert.equal(timing.mode, mode);
      assert.equal(timing.provider, "claude");
      assert.equal(timing.stage, "done");
      assert(timing.id);
      assert.equal(timing.id, state.timing.id);
      assert.deepEqual(timing.durations, state.timing.durations);
      const total = Object.values(timing.durations).reduce(
        (sum, ms) => sum + ms,
        0,
      );
      assert.equal(total, timing.since - timing.started);
      assert(timing.started > 0 && timing.since >= timing.started);
      for (const step of mode === "ai"
        ? ["waiting", "analysis", "validation", "graph"]
        : ["graph"]) {
        const ms = timing.durations[step];
        assert(
          Number.isFinite(ms) && ms >= 0,
          mode + " missing timing for " + step,
        );
      }
      assert(fs.existsSync(path.join(cwd, state.title, "model.json")));
      await page.screenshot({
        path: path.join(cwd, mode + ".png"),
        animations: "disabled",
      });
      await report.click();
      assert.equal(await report.getAttribute("aria-expanded"), "false");
      noCLI();
      console.log(mode, state.title, timing);
      return state;
    }
    async function restart() {
      const response = page.waitForResponse(url + "api/new");
      await button("다른 산출물로 시작").click();
      assert.equal((await response).status(), 200);
      await home.waitFor();
      const fresh = await session();
      assert(
        !fresh.facts && !fresh.practiceJob && !fresh.timing,
        "Previous session leaked into new review",
      );
    }
    async function practice(force = false) {
      await page.locator(".practiceExample summary").click();
      const fresh = page.getByRole("checkbox", { name: /새로 분석/ });
      assert.equal(await fresh.isChecked(), false);
      if (force) await fresh.check();
      const response = page.waitForResponse(url + "api/practice");
      await button("AI로 연습 시작").click();
      assert.equal((await response).status(), 200);
    }

    await page.goto(url);
    await home.waitFor();
    assert.equal(
      await page.locator(".practiceExample").getAttribute("open"),
      null,
    );
    await home.click();
    const example = await review("test");
    assert.equal(example.source, "reference");
    assert.deepEqual(handoffs(), [], "Offline test handed input to AI");

    // The offline reference must never seed the AI result cache.
    await restart();
    await practice();
    const waiting = await stage("ai", "waiting");
    await page
      .locator(".currentTime")
      .getByText("대화 연결 대기 중", { exact: true })
      .waitFor();
    const { ontology_request: req } = JSON.parse(
      await java("listen", "--port", new URL(url).port),
    );
    assert.match(req.review, /^review-[a-f0-9]{8}$/);
    assert(req.input.startsWith(req.review + "-input-"));
    const analysis = await stage("ai", "analysis");
    await page
      .locator(".currentTime")
      .getByText("AI 결과 대기 중", { exact: true })
      .waitFor();
    assert.equal(analysis.timing.id, waiting.timing.id);
    assert.equal(read(req.input, "studio-timing.json").stage, "analysis");
    const snippets = read(req.input, "snippets.json");
    const facts = fixture.facts.map((f) => ({
      ...f,
      row: snippets[f.row].row,
    }));
    fs.writeFileSync(
      path.join(cwd, req.input, "ai.json"),
      JSON.stringify({ facts }),
    );
    await delay(1100);
    await java(
      "complete",
      req.review,
      "--input",
      req.input + "/rows.json",
      "--facts",
      req.input + "/ai.json",
    );
    const ai = await review("ai");
    assert(
      ai.timing.durations.analysis >= 1000,
      "AI wait must include the simulated response delay",
    );
    assert.equal(ai.title, req.review);
    assert.deepEqual(
      read(req.input, "studio-timing.json"),
      read(req.review, "studio-timing.json"),
    );
    assert.equal(ai.timing.id, waiting.timing.id);
    assert.equal(ai.source, "practice");
    assert.equal(ai.facts[0].evidence[0].origin, "AI");
    const before = handoffs();

    // No listener or proposal is supplied for this run.
    await restart();
    await practice();
    const reuse = await review("reuse");
    assert.deepEqual(reuse.facts, ai.facts);
    assert.deepEqual(reuse.kg, ai.kg);
    assert(ai.kg?.nodes?.length > 0);
    assert.notEqual(ai.title, reuse.title);
    assert.deepEqual(handoffs(), before, "Cache hit issued a new AI handoff");
    assert.notEqual(reuse.timing.id, ai.timing.id);

    // Explicit reanalysis must bypass the cache without ever starting a local CLI.
    await restart();
    await practice(true);
    const fresh = await stage("ai", "waiting");
    assert.notEqual(fresh.timing.id, ai.timing.id);
    await page
      .getByText(/아직 대화에서 요청을 받지 않았습니다/)
      .waitFor({ timeout: 20000 });
    await button("연습 중단").click();
    await home.waitFor();
    // A user document is distinct from Practice. Revalidate cached facts and
    // reject partial, changed or renamed inputs, even under a reused project.
    const post = async (route, data = {}) => {
      const r = await page.request.post(url + "api/" + route, {
        headers: { Origin: new URL(url).origin },
        data,
      });
      const result = await r.json();
      assert.equal(r.status(), 200, JSON.stringify(result));
      return result;
    };
    const records = ["회원은 주문을 생성한다.", "주문은 상품을 포함한다."].map(
      (text, i) => ({
        file: "업무/주문.txt",
        location: i + 1 + "줄",
        cells: [text],
      }),
    );
    const upload = { records, selected: [0, 1] };
    const input = await post("assistant", upload);
    const listener = JSON.parse(
      await java("listen", "--port", new URL(url).port),
    );
    assert.deepEqual(listener.ontology_request, input);
    assert.equal(
      JSON.parse(await java("listen", "--port", new URL(url).port)).waiting,
      false,
    );
    const complete = () =>
      java(
        "complete",
        input.review,
        "--input",
        input.input + "/rows.json",
        "--facts",
        "proposal.json",
      );
    const file = path.join(cwd, "proposal.json");
    fs.writeFileSync(file, '{"facts":[]}');
    await assert.rejects(complete());
    await stage("ai", "failed");
    assert(!fs.existsSync(path.join(cwd, input.review, "model.json")));
    fs.writeFileSync(
      file,
      JSON.stringify({
        facts: [
          {
            kind: "relation",
            row: 0,
            subject: "회원",
            name: "생성",
            object: "주문",
          },
        ],
      }),
    );
    await complete();
    const original = await stage("ai", "done");
    assert(original.timing.durations.failed >= 0);
    assert(!JSON.stringify(original.timing).includes("회원"));
    await post("new");
    const copy = await post("assistant", upload);
    assert.equal(copy.timing.mode, "reuse");
    assert.deepEqual(copy.facts, original.facts);
    assert.notEqual(copy.title, original.title);
    for (const change of [
      { selected: [0] },
      { records: records.map((r) => ({ ...r, file: "다른경로/주문.txt" })) },
      {
        records: [
          records[0],
          { ...records[1], cells: ["주문은 상품을 참조한다."] },
        ],
      },
    ]) {
      await post("new");
      const next = await post("assistant", { ...upload, ...change });
      assert(next.input && !next.facts);
      await stage("ai", "waiting");
    }
    assert.deepEqual(errors, []);
    noCLI();
    console.log(
      "Offline test, Claude handoff, timing and duplicate input reuse OK",
    );
  } finally {
    server.kill();
    await browser?.close();
  }
})();
