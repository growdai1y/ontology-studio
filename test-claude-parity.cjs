// Compare Studio's two conversation modes in Chromium. Neither desktop host nor a live AI is required.
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const fixture = require("./examples/practice/cafe-reference.json");
const jar = path.resolve(
  process.env.ONTO_JAR || "java/launcher/target/ontology.jar",
);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-parity-"));
const viewport = { width: 1440, height: 1000 };

async function exercise(browser, claude) {
  const mode = claude ? "claude" : "conversation";
  const cwd = path.join(root, mode);
  fs.mkdirSync(cwd);
  // Fail even if an attempted CLI fallback is swallowed by the server.
  const bin = path.join(cwd, "codex");
  const marker = path.join(cwd, "cli-called");
  fs.writeFileSync(bin, '#!/bin/sh\necho called >> "$CLI_MARKER"\nexit 1\n', {
    mode: 0o700,
  });
  const env = { ...process.env, ONTO_CODEX_BIN: bin, CLI_MARKER: marker };
  const server = spawn(
    "java",
    ["-jar", jar, "ui", "--" + mode, "--port", "0", "--review", "result"],
    {
      cwd,
      env,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const firstLine = (child) =>
    createInterface({ input: child.stdout })[Symbol.asyncIterator]().next();
  let listener, page;
  const shots = {};
  const errors = [];
  try {
    const { value: url } = await firstLine(server);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    page = await browser.newPage({
      viewport,
      deviceScaleFactor: 1,
      locale: "ko-KR",
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const status = async () =>
      (await page.request.get(url + "api/session")).json();
    async function shot(name) {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      });
      shots[name] = await page.screenshot({
        animations: "disabled",
        caret: "hide",
        path: path.join(cwd, name + ".png"),
      });
    }
    await page.goto(url);
    await page.getByText("AI · 현재 대화", { exact: true }).waitFor();
    assert.equal((await status()).conversation, true);
    assert.equal(
      await page.locator(".practiceExample").getAttribute("open"),
      null,
    );
    await shot("home");
    await page.getByLabel("산출물 파일", { exact: true }).setInputFiles({
      name: "요구사항.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("회원은 주문을 생성한다."),
    });
    const generate = button("AI로 온톨로지 생성");
    await generate.waitFor();
    assert(await generate.isEnabled());
    await shot("upload");
    await page.reload();
    await page.locator(".practiceExample summary").click();
    const start = button("AI로 연습 시작");
    await start.waitFor();
    await shot("practice");

    function listen() {
      listener = spawn(
        "java",
        ["-jar", jar, "listen", "--port", new URL(url).port],
        {
          cwd,
          env,
          timeout: 30000,
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      return firstLine(listener);
    }
    // Let Codex claim Practice normally. Claude must still accept the request
    // after the old 6.5-second automatic Codex CLI fallback window has closed.
    const early = claude ? null : listen();
    const accepted = page.waitForResponse(
      (r) => r.url() === url + "api/practice",
    );
    await start.click();
    assert.equal((await accepted).status(), 200);
    await page.locator(".practiceJob").waitFor();
    if (claude) {
      await delay(8000);
      assert(!fs.existsSync(marker), "Claude attempted a Codex CLI fallback");
      assert(
        !fs.existsSync(path.join(cwd, "result")),
        "Unexpected automatic completion",
      );
      assert(!["cli", "failed"].includes((await status()).practiceJob.phase));
    }
    const message = await (early || listen());
    assert(!message.done, mode + " did not return a listen request");
    const req = JSON.parse(message.value).ontology_request;
    assert.equal(req.review, "result");
    assert.match(req.input, /^result-input-[a-f0-9]{8}$/);
    const input = path.join(cwd, req.input);
    const excerpts = JSON.parse(
      fs.readFileSync(path.join(input, "snippets.json")),
    );
    assert.equal(excerpts.length, 27);
    const facts = fixture.facts.map((f) => ({
      ...f,
      row: excerpts[f.row].row,
    }));
    fs.writeFileSync(path.join(input, "ai.json"), JSON.stringify({ facts }));
    execFileSync(
      "java",
      [
        "-jar",
        jar,
        "complete",
        req.review,
        "--input",
        req.input + "/rows.json",
        "--facts",
        req.input + "/ai.json",
      ],
      { cwd, env, timeout: 60000 },
    );
    await page.locator(".proof").first().waitFor();
    const result = await status();
    assert.equal(result.source, "practice");
    assert.equal(result.facts.length, facts.length);
    assert.equal(result.facts[0].evidence[0].origin, "AI");
    await page.getByText("전체 보기", { exact: true }).first().click();
    assert.equal(await page.locator(".mapNode").count(), 9);
    assert.equal(await page.locator(".mapEdge").count(), 8);
    await shot("review");
    assert.deepEqual(errors, []);
    assert(!fs.existsSync(marker), mode + " invoked Codex CLI");
    return shots;
  } finally {
    listener?.kill();
    server.kill();
    await page?.close();
  }
}

(async () => {
  console.log("Screenshots:", root);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const codex = await exercise(browser, false);
    const claude = await exercise(browser, true);
    const compare = await browser.newPage({ viewport });
    for (const name of Object.keys(codex)) {
      const count = await compare.evaluate(
        async (encoded) => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          const images = [];
          for (const png of encoded) {
            const img = new Image();
            img.src = "data:image/png;base64," + png;
            await img.decode();
            canvas.width = img.width;
            canvas.height = img.height;
            ctx.drawImage(img, 0, 0);
            images.push(ctx.getImageData(0, 0, img.width, img.height).data);
          }
          const [a, b] = images;
          let changed = 0;
          for (let i = 0; i < a.length; i += 4)
            if (
              a[i] !== b[i] ||
              a[i + 1] !== b[i + 1] ||
              a[i + 2] !== b[i + 2] ||
              a[i + 3] !== b[i + 3]
            )
              changed++;
          return changed;
        },
        [codex[name], claude[name]].map((image) => image.toString("base64")),
      );
      assert.equal(
        count,
        0,
        name + ": " + count + " differing pixels in " + root,
      );
      console.log(name, "pixel match");
    }
    console.log(
      "Claude delayed listen, complete and review without Codex CLI OK",
    );
  } finally {
    await browser.close();
  }
})();
