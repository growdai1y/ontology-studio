import { strict as assert } from "node:assert";
import { extract, generate, csv } from "./extract.mjs";
import { Parser } from "n3";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const line = (s) => ({ file: "x", location: "1줄", cells: [s] });
const fact = {
  row: 0,
  kind: "relation",
  subject: "고객",
  object: "주문",
  name: "생성",
};
for (const s of [
  "고객은 주문을 생성하지 않는다.",
  "고객은 주문을 생성 안 한다.",
  "고객은 주문을 생성할 수 없다.",
])
  assert.equal(extract([line(s)], [fact]).facts.length, 0);
assert.equal(
  extract(
    [line("고객은 주문을 생성한다.")],
    [
      { ...fact, kind: "subclass" },
      { ...fact, name: "판매" },
    ],
  ).facts.length,
  1,
);
for (const s of [
  "담당자: 김예시",
  "전화번호: 010-1234-5678",
  "이메일: sample@example.org",
]) {
  const d = extract([line(s)]);
  assert(!d.facts.length && !d.snippets[0]);
}
assert.equal(
  extract([line("주문은 최소 1개의 상품을 포함해야 한다.")]).facts[0].object,
  "상품",
);
assert.equal(
  extract([line("금액: 기준 금액은 1.5원이다.")]).facts[0].description,
  "기준 금액은 1.5원이다",
);
const sheet = (s) =>
  extract(
    csv(s).map(([location, cells]) => ({ location, cells, file: "a.csv" })),
  );
const tab = sheet(
  "요구사항ID,요구사항내용,담당자\nREQ-1,회원은 도서를 구매한다.,김예시",
);
assert.equal(tab.facts[0].object, "도서");
assert(!JSON.stringify(tab.snippets).includes("김예시"));
const attrs = sheet(
  "테이블명,컬럼명,데이터타입\n회원,ID,integer\n주문,ID,integer",
).facts;
assert.deepEqual(
  attrs.map((v) => v.name),
  ["회원.ID", "주문.ID"],
);
const candidate = tab.facts.map((v) => ({ ...v, selected: true }));
const make = (doc) =>
  generate(
    candidate,
    new Parser().parse(
      "@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . " +
        doc,
    ),
    "urn:demo:",
  );
assert.equal(
  make("<urn:onto-studio:sourceEvidence> a owl:ObjectProperty .").errors.length,
  1,
);
assert.deepEqual(
  make('<urn:test> a owl:ObjectProperty ; rdfs:label "도서 구매" .').impact,
  ["urn:test"],
);
const tmp = mkdtempSync(path.join(tmpdir(), "skill-test-"));
const run = (...args) =>
  execFileSync(
    process.execPath,
    [".agents/skills/ontology-studio/ontology.cjs", ...args],
    { encoding: "utf8", stdio: "pipe" },
  );
const demo = path.join(tmp, "review");
const input = path.join(tmp, "text.txt");
const ai = path.join(tmp, "ai.json");
writeFileSync(input, "도서관은 도서를 대출한다.\n고객은 주문을 생성 안 한다.");
writeFileSync(
  ai,
  JSON.stringify({
    facts: [
      {
        row: 0,
        kind: "relation",
        subject: "도서관",
        object: "도서",
        name: "대출",
      },
      { ...fact, row: 1 },
    ],
  }),
);
assert.equal(
  JSON.parse(run("prepare", demo, "--facts", ai, input)).candidates,
  1,
);
const preflight = path.join(tmp, "preflight");
run("prepare", preflight, "examples/requirements.txt");
assert.deepEqual(readdirSync(preflight), ["snippets.json"]);
assert.throws(() =>
  run("export", preflight, path.join(tmp, "rules.ttl"), "C1"),
);
const md = path.join(demo, "review.md");
writeFileSync(md, readFileSync(md, "utf8").replace("[ ]", "[x]"));
const ttl = path.join(tmp, "final.ttl");
run("export", demo, ttl, "checked");
const text = readFileSync(ttl, "utf8");
assert(!text.includes("대출한다"));
assert(text.includes("도서관"));
assert(new Parser().parse(text).length > 0);
assert.throws(() => run("export", demo, ttl, "C1"));
console.log("Native skill tests OK");
const dateRows = sheet("테이블명,컬럼명,데이터타입\n책,출간일,date").facts.map(
  (v) => ({ ...v, selected: true }),
);
const dates = generate(dateRows, [], "urn:demo:").q;
assert(
  dates.some(
    (v) =>
      v.predicate.value.endsWith("#range") &&
      v.object.value.endsWith("#string"),
  ),
);
assert(dates.some((v) => v.object.value.includes("원본 자료형 date")));
