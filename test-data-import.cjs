// Run with node test-data-import.cjs. File API stubs exercise the real picker and mapping UI.
const { chromium } = require("playwright-core");
const { buildSync } = require("esbuild");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ttl=fs.readFileSync(path.join(__dirname,"examples/vip/cafe-model.ttl"),"utf8");
const code = buildSync({
  stdin: {
    contents: `
  import React from "react";
  import {createRoot} from "react-dom/client";
  import DataImport from "./DataImport.jsx";
  import {facts} from "./examples/practice/cafe-reference.json";
  createRoot(document.getElementById("root")).render(<DataImport facts={facts} ttl={${JSON.stringify(ttl)}} onImport={async file=>{
    window.upload = {name:file.name,text:await file.text()};
  }}/>);
`,
    loader: "jsx",
    resolveDir: __dirname,
  },
  bundle: true,
  write: false,
}).outputFiles[0].text;
const input = (name, text) => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(text),
});
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1170, height: 870 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.route("http://studio.test/**", async (route) => {
      const uri = new URL(route.request().url());
      if (uri.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div>',
        });
      const kind = uri.pathname.split("/").at(-1);
      const text = route.request().postData();
      const records =
        kind === "xlsx"
          ? JSON.parse(text)
          : text
              .split("\n")
              .map((r, i) => [
                i + 1 + "행",
                r.split(kind === "csv" ? "," : "\t"),
              ]);
      await route.fulfill({ json: { records } });
    });
    const open = async () => {
      await page.goto("http://studio.test/");
      await page.addStyleTag({
        content: ["style.css", "data-import.css"]
          .map((p) => fs.readFileSync(path.join(__dirname, p), "utf8"))
          .join("\n"),
      });
      await page.addScriptTag({ content: code });
    };
    const select = (name, files) =>
      page.getByLabel(name, { exact: true }).setInputFiles(files);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const verify = async () => {
      await click("가져오기");
      await page.waitForFunction(() => window.upload);
      return page.evaluate(() => JSON.parse(window.upload.text));
    };
    await open();
    await select("데이터 파일", [
      input("주문.csv", "주문번호,회원ID\n1042,007"),
      input("회원.tsv", "회원ID\t회원명\n007\t김하늘"),
    ]);
    const kg = await verify();
    assert.equal(kg.nodes[1].label, "김하늘");
    assert.deepEqual(kg.edges, [
      { source: "회원:007", property: "생성", target: "주문:1042", row: 2 },
    ]);
    assert.equal(kg.values[0].value, "1042");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    const download = page.waitForEvent("download");
    await click("매핑 저장");
    const config = await (await download).path();
    assert(!fs.readFileSync(config, "utf8").includes("김하늘"));
    await page.getByLabel("회원ID 매핑").selectOption("");
    await page.getByText(/관계 0개/).waitFor();
    await select("매핑 파일", config);
    await page.getByText("매핑을 적용했습니다.").waitFor();
    await page.getByText(/관계 1개/).waitFor();
    await open();
    await select("데이터 파일", [
      input("회원.jsonl", '{"id":"1"}\n{"id":"1"}'),
    ]);
    await page.getByText(/중복된 개체 ID/).waitFor();
    assert(
      await page
        .getByRole("button", { name: "가져오기", exact: true })
        .isDisabled(),
    );
    await open();
    await select(
      "데이터 파일",
      input(
        "카페.json",
        JSON.stringify({
          회원: [{ id: "a" }],
          주문: [{ id: "x", 회원ID: "b" }],
        }),
      ),
    );
    await page.getByText(/찾지 못했습니다/).waitFor();
    await open();
    await select(
      "데이터 파일",
      input(
        "카페.xlsx",
        JSON.stringify([
          ["회원 · 1행", ["id"]],
          ["회원 · 3행", ["7"]],
          ["주문 · 1행", ["id", "회원ID"]],
          ["주문 · 8행", ["2", "7"]],
        ]),
      ),
    );
    const workbook = await verify();
    assert.equal(workbook.edges[0].row, 8);
    assert.equal(workbook.nodes[0].row, 3);
    await open();
    await select(
      "데이터 파일",
      input(
        "주문.jsonl",
        '{"id":123456789123456789,"주문번호":"001"}\n\n{"id":2,"주문번호":"002"}',
      ),
    );
    const stream = await verify();
    assert.equal(stream.nodes[0].id, "주문:123456789123456789");
    assert.equal(stream.nodes[1].row, 3);
    await open();
    await select("KG 파일", input("direct.json.gz", "unchanged"));
    await page.waitForFunction(() => window.upload);
    assert.equal(await page.evaluate(() => window.upload.text), "unchanged");
    await open();
    await select("데이터 파일",input("sample.ttl",ttl));
    await page.locator(".diFinal").waitFor();
    const error=await page.locator("[role=alert]").allTextContents();
    assert.deepEqual(error,[]);
    const rdf=await verify();
    assert.equal(rdf.nodes.length,96);
    assert.equal(rdf.edges.length,121);
    assert.equal(rdf.values.length,105);
    assert(rdf.values.some(v=>v.source==="line1"&&v.property==="수량"&&v.value==="2"));
    await open();
    await select("데이터 파일",input("unknown.ttl","<urn:entity:1> a <urn:class:Unknown> ."));
    await page.getByText(/현재 온톨로지에 없는 유형/).waitFor();
    assert.deepEqual(errors, []);
    console.log("Data import UI passed");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
