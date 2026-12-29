const { extract, generate, csv, kinds } = require("./extract.mjs");
const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const { Parser, Writer } = require("n3");
const [cmd, dir, ...args] = process.argv.slice(2);
const enc = (t) => JSON.stringify(t, null, 2);
const root = "https://example.org/generated#";
const safe = (s) =>
  String(s)
    .replace(/[\r\n\t]/g, " ")
    .replace(/[&<>|*\[\]_`\\]/g, (v) => "&#" + v.charCodeAt(0) + ";");
function parse(file) {
  const kind = path.extname(file).slice(1).toLowerCase(),
    label = path.basename(file);
  if (!fs.statSync(file).isFile() || fs.statSync(file).size > 10485760)
    throw Error("10 MiB 이하의 일반 파일만 읽을 수 있습니다.");
  const buffer = fs.readFileSync(file);
  let rows;
  if (["pdf", "docx", "xlsx"].includes(kind)) {
    const fd = fs.openSync(file, "r");
    let raw;
    try {
      raw = execFileSync(
        "java",
        [
          "-Xmx384m",
          "-Dfile.encoding=UTF-8",
          "-cp",
          [".", "lib/*"].join(path.delimiter),
          "Documents",
          kind,
        ],
        {
          cwd: __dirname,
          stdio: [fd, "pipe", "pipe"],
          timeout: 35000,
          maxBuffer: 6 * 1024 * 1024,
        },
      );
    } finally {
      fs.closeSync(fd);
    }
    const output = JSON.parse(raw);
    if (output.error) throw Error(output.error);
    rows = output.records;
  } else if (["txt", "md", "csv", "tsv"].includes(kind)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (text.length > 500000) throw Error("50만 자를 넘는 문서입니다.");
    rows = ["csv", "tsv"].includes(kind)
      ? csv(text, kind === "csv" ? "," : "\t")
      : text
          .split(/\r?\n/)
          .map((s, i) => [i + 1 + "줄", [s]])
          .filter((v) => v[1][0].trim());
  } else throw Error("지원 형식은 PDF, DOCX, XLSX, CSV, TSV, TXT, MD입니다.");
  return rows.map(([location, cells]) => ({ file: label, location, cells }));
}
function save(name, content) {
  fs.writeFileSync(path.join(dir, name), content, { mode: 0o600, flag: "wx" });
}
function read(name) {
  return fs.readFileSync(path.join(dir, name), "utf8");
}
function writeReview(records, ai = []) {
  const result = extract(records, ai, true);
  const facts = result.facts;
  const locations = records
    .map((v, row) => ({
      row,
      file: v.file,
      location: v.location,
      text: result.snippets[row],
    }))
    .filter((v) => v.text);
  save("snippets.json", enc(locations));
  if (!ai.length) {
    console.log(
      enc({
        snippets: locations.length,
        input: path.join(dir, "snippets.json"),
      }),
    );
    return;
  }
  if (!facts.length) throw Error("원문 대조를 통과한 AI 후보가 없습니다.");
  const unmatched = records
    .map((v, row) => ({ ...v, row }))
    .filter((v) => result.missed.includes(records[v.row]));
  const lines = [
    "# 온톨로지 검토표",
    "",
    "후보 " +
      facts.length +
      "건 · 미추출 " +
      result.missed.length +
      "행 · 검토 전",
    "",
    "반영할 번호를 대화에서 지정하거나 아래 체크박스에 x를 표시하세요. 관계에 필요한 클래스도 함께 생성합니다. 수량·의무 조건은 별도 검토가 필요합니다.",
    "",
    "## 후보 목록",
    "",
  ];
  for (const [i, v] of facts.entries()) {
    const wording = [v.subject, v.name, v.object]
      .filter(Boolean)
      .map(safe)
      .join(" → ");
    lines.push(
      "- [ ] **C" +
        (i + 1) +
        "**  " +
        kinds[v.kind] +
        " · " +
        wording +
        (v.kind === "data" && v.object === "date"
          ? " (OWL 2 DL 저장 형식 xsd:string)"
          : "") +
        (v.description ? " — " + safe(v.description) : ""),
      "  - " +
        v.evidence
          .map(
            (e) => safe(e.file) + " · " + safe(e.location) + " · " + e.origin,
          )
          .join(" / "),
    );
  }
  lines.push(
    "",
    "## 미추출 위치",
    "",
    ...unmatched
      .slice(0, 100)
      .map(
        (v) =>
          "- " +
          safe(v.file) +
          " · " +
          safe(v.location) +
          " (행 ID " +
          v.row +
          ")",
      ),
    "",
    "## 검토 메모",
    "",
    "부정문, 중복, 모호한 관계를 검토하세요. 검토표에는 근거 원문을 복사하지 않습니다. 직접 입력된 개념 정의는 후보 설명에 들어갑니다.",
  );
  save("review.md", lines.join("\n") + "\n");
  save(
    "candidates.json",
    enc(
      facts.map((v) => ({
        ...v,
        evidence: v.evidence.map(({ line, ...e }) => e),
      })),
    ),
  );
  const draft = generate(
    facts.map((v) => ({ ...v, selected: true })),
    [],
    root,
    false,
  );
  if (!draft.errors.length && draft.changes.length)
    save(
      "draft.ttl",
      new Writer({ format: "N-Triples" }).quadsToString(draft.q),
    );
  console.log(
    enc({
      candidates: facts.length,
      missed: result.missed.length,
      errors: draft.errors,
      review: path.join(dir, "review.md"),
    }),
  );
}
function main() {
  if (!dir)
    throw Error(
      "prepare <새 폴더> <파일...> 또는 export <검토 폴더> <새 TTL> [C1,C2]",
    );
  if (cmd === "prepare") {
    let files = args,
      ai = [];
    if (files[0] === "--facts") {
      ai = JSON.parse(fs.readFileSync(files[1], "utf8")).facts;
      files = files.slice(2);
    }
    if (!Array.isArray(ai) || ai.length > 500) throw Error("AI 후보 형식 오류");
    if (
      !files.length ||
      files.length > 10 ||
      new Set(files.map((f) => path.basename(f))).size !== files.length
    )
      throw Error("파일명 중복 없이 1~10개를 지정하세요.");
    let records = [];
    for (const f of files) {
      records.push(...parse(f));
      if (
        records.length > 5000 ||
        records.reduce((n, v) => n + v.cells.join("").length, 0) > 500000
      )
        throw Error("5,000행 또는 50만 자 초과");
    }
    fs.mkdirSync(dir, { mode: 0o700 });
    writeReview(records, ai);
  } else if (cmd === "export") {
    const [output, selection, existing] = args;
    const facts = JSON.parse(read("candidates.json"));
    if (
      existing ||
      !fs.existsSync(path.join(dir, "draft.ttl")) ||
      facts.some(
        (v) => !v.evidence?.length || v.evidence.some((e) => e.origin !== "AI"),
      )
    )
      throw Error("AI 초안의 검토 항목만 내보낼 수 있습니다.");
    const picked =
      selection && selection !== "checked"
        ? selection.split(",")
        : [...read("review.md").matchAll(/^- \[[xX]\] \*\*(C\d+)\*\*/gm)].map(
            (v) => v[1],
          );
    const ids = new Set(picked);
    if (
      !ids.size ||
      picked.some(
        (v) => !/^C[1-9][0-9]*$/.test(v) || Number(v.slice(1)) > facts.length,
      )
    )
      throw Error("승인한 후보 번호를 확인하세요.");
    const base = process.env.ONTO_BASE_IRI || root;
    if (!/^https?:\/\/[^\s<>"{}|^\\]+[#/]$/.test(base))
      throw Error("기본 IRI 오류");
    const model = generate(
      facts.map((v, i) => ({ ...v, selected: ids.has("C" + (i + 1)) })),
      [],
      base,
      false,
    );
    if (model.errors.length) throw Error(model.errors.join("\n"));
    if (model.impact.length)
      throw Error(
        "기존 속성에 전역 제약을 추가합니다. 새 속성명으로 구분하세요. " +
          model.impact.join(", "),
      );
    const text = new Writer({ format: "N-Triples" }).quadsToString(model.q);
    new Parser().parse(text);
    fs.writeFileSync(output, text, { flag: "wx", mode: 0o600 });
    console.log(
      enc({
        approved: ids.size,
        added: model.changes.length,
        linked: model.linked,
        output,
      }),
    );
  } else throw Error("prepare 또는 export를 사용하세요.");
}
try {
  main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
