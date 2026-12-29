const { execFile } = require("node:child_process");
const path = require("node:path");
const { Parser, Writer, Store, DataFactory } = require("n3");
const { namedNode, quad } = DataFactory;
let busy = false;
function respond(res, code, data) {
  if (res.destroyed) return;
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
module.exports = async function reason(req, res) {
  const host = req.headers.host;
  const validate = req.url === "/api/validate",
    explain = req.url === "/api/explain";
  if (
    req.method !== "POST" ||
    !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
    (req.headers.origin && req.headers.origin !== "http://" + host) ||
    req.headers["content-type"] !==
      (validate || explain ? "application/json" : "application/n-triples")
  )
    return respond(res, 403, { error: "로컬 편집기 요청 형식을 확인하세요." });
  if (busy)
    return respond(res, 409, { error: "이전 추론이 끝난 뒤 다시 시도하세요." });
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024)
        return respond(res, 413, {
          error: "입력 파일은 2 MiB 이하여야 합니다.",
        });
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = validate || explain ? JSON.parse(raw) : { text: raw };
    if (typeof body.text !== "string") throw Error("모델 데이터가 필요합니다.");
    if (
      explain &&
      (typeof body.target !== "string" || body.target.length > 4096)
    )
      throw Error("대상 IRI를 확인하세요.");
    const input = new Parser({ format: "N-Triples" }).parse(body.text);
    let shapes = [];
    if (validate) {
      if (typeof body.shapes !== "string")
        throw Error("Turtle 제약 문서가 필요합니다.");
      shapes = new Parser({ format: "text/turtle" }).parse(body.shapes);
      const sh = "http://www.w3.org/ns/shacl#";
      for (const t of shapes) {
        if (
          [t.predicate, t.object].some(
            (term) =>
              term.termType === "NamedNode" &&
              term.value.startsWith(sh) &&
              /^(sparql|select|ask|construct|js|SPARQL|JS|validator|nodeValidator|propertyValidator|rule|target$)/.test(
                term.value.slice(sh.length),
              ),
          )
        )
          throw Error(
            "SHACL Core 제약만 지원합니다. SPARQL 및 실행형 제약을 제거하세요.",
          );
      }
      if (
        !shapes.some((t) =>
          [
            "targetNode",
            "targetClass",
            "targetSubjectsOf",
            "targetObjectsOf",
          ].includes(
            t.predicate.value.startsWith(sh)
              ? t.predicate.value.slice(sh.length)
              : "",
          ),
        )
      )
        throw Error(
          "검증 대상을 sh:targetClass 또는 sh:targetNode 등으로 지정하세요.",
        );
    }
    if (!input.length) throw Error("온톨로지에 문장이 없습니다.");
    if (
      input.some(
        (t) => t.predicate.value === "http://www.w3.org/2002/07/owl#imports",
      )
    )
      throw Error("Imports 탭에서 참조 모델을 먼저 병합하세요.");
    if (busy) return respond(res, 409, { error: "다른 추론이 진행 중입니다." });
    const graph = new Store(input);
    const print = (q) => new Writer({ format: "N-Triples" }).quadsToString(q);
    const cwd = __dirname;
    const child = execFile(
      "java",
      [
        "-Xmx512m",
        "-Dfile.encoding=UTF-8",
        "-cp",
        "." + path.delimiter + (validate ? "jena.jar" : "lib/*"),
        validate ? "Validate" : "Reason",
        ...(explain ? [body.target] : []),
      ],
      {
        cwd,
        timeout: 60000,
        killSignal: "SIGKILL",
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, out, stderr) => {
        busy = false;
        if (res.destroyed) return;
        if (err) {
          console.error(stderr.slice(0, 800));
          return respond(res, 500, {
            error: err.killed
              ? "추론 시간 제한(60초)을 초과했습니다."
              : err.code === "ENOENT"
                ? "Java 17 이상을 설치하세요."
                : "Java 추론기 실행 실패 · 라이브러리와 서버 로그를 확인하세요.",
          });
        }
        try {
          if (validate) {
            if (out.startsWith("ERROR "))
              return respond(res, 422, { error: out.slice(6, 1506) });
            const report = new Store(
              new Parser({ format: "N-Triples" }).parse(out),
            );
            const sh = (k) => namedNode("http://www.w3.org/ns/shacl#" + k);
            const conforms = report.getObjects(null, sh("conforms"), null)[0]
              ?.value;
            if (!conforms) throw Error("검증 보고서가 없습니다.");
            const rows = report
              .getObjects(null, sh("result"), null)
              .map((node) =>
                [
                  "focusNode",
                  "resultPath",
                  "resultSeverity",
                  "sourceConstraintComponent",
                  "resultMessage",
                ].map((k) =>
                  report
                    .getObjects(node, sh(k), null)
                    .map((v) => v.value)
                    .join(" · "),
                ),
              );
            return respond(res, 200, {
              conforms: conforms === "true",
              rows,
              report: out,
            });
          }
          const data = JSON.parse(out);
          if (data.error)
            return respond(res, 422, { error: data.error.slice(0, 1500) });
          if (explain) return respond(res, 200, data);
          const extra = [];
          data.rows = data.rows.filter(([a, p, b]) => {
            const t = quad(namedNode(a), namedNode(p), namedNode(b));
            if (graph.has(t)) return false;
            graph.addQuad(t);
            extra.push(t);
            return true;
          });
          respond(res, 200, { ...data, extra: print(extra) });
        } catch {
          respond(res, 500, { error: "HermiT 응답을 읽지 못했습니다." });
        }
      },
    );
    busy = true;
    res.once("close", () => {
      if (!res.writableEnded) child.kill("SIGKILL");
    });
    child.stdin.on("error", () => {});
    child.stdin.end(print(input) + (validate ? "\0" + print(shapes) : ""));
  } catch (e) {
    respond(res, 400, { error: e.message });
  }
};
