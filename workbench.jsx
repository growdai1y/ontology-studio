import { Explain } from "./extensions.jsx";
import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Download,
  Upload,
  Database,
  RefreshCw,
  Network,
  Search,
  ArrowRight,
} from "lucide-react";
const workerURL = URL.createObjectURL(
  new Blob([WORKER_SOURCE], { type: "text/javascript" }),
);
export function execute(payload, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerURL);
    const timer = setTimeout(
      () => finish(null, "20초 실행 제한을 넘었습니다."),
      20000,
    );
    function cancel() {
      finish(null, "실행을 중단했습니다.");
    }
    function finish(data, error) {
      clearTimeout(timer);
      worker.terminate();
      signal?.removeEventListener("abort", cancel);
      if (error) reject(Error(error));
      else resolve(data);
    }
    signal?.addEventListener("abort", cancel);
    worker.onmessage = (e) => finish(e.data, e.data.error);
    worker.onerror = (e) =>
      finish(null, e.message || "분석 모듈을 실행할 수 없습니다.");
    worker.postMessage(payload);
  });
}
const examples = [
  [
    "개체와 유형",
    `SELECT ?individual ?class WHERE {
  ?individual a owl:NamedIndividual, ?class .
  ?class a owl:Class .
}
ORDER BY ?individual ?class`,
  ],
  [
    "클래스 계층",
    `SELECT ?class ?parent WHERE {
  ?class rdfs:subClassOf ?parent .
  FILTER(isIRI(?parent))
}`,
  ],
  [
    "속성 정의",
    `SELECT ?property ?domain ?range WHERE {
  ?property rdfs:domain ?domain ; rdfs:range ?range .
}`,
  ],
  ["개체 존재 여부", "ASK { ?individual a owl:NamedIndividual }"],
];
const prefix =
  "PREFIX owl: <http://www.w3.org/2002/07/owl#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n\n";
function save(text, file, type = "text/turtle") {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Grid({ columns, rows, render }) {
  return (
    <div className="grid">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 1000).map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{render ? render(v, j) : v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Fuseki({ load, text }) {
  const [url, U] = useState("http://localhost:3030/knowledge"),
    [graph, G] = useState("https://example.org/graph/ontology"),
    [msg, message] = useState(""),
    [busy, B] = useState(false);
  const abort = useRef();
  useEffect(() => () => abort.current?.abort(), []);
  async function sync(write) {
    try {
      let endpoint = new URL(url.trim());
      if (
        !["http:", "https:"].includes(endpoint.protocol) ||
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash ||
        endpoint.pathname === "/"
      )
        throw Error("데이터셋 주소를 확인하세요.");
      if (!/^https?:\/\/[^\s<>"{}|^\\]+$/.test(graph))
        throw Error("명명 그래프의 HTTP(S) IRI를 입력하세요.");
      endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/data";
      endpoint.searchParams.set("graph", graph);
      if (
        write &&
        !confirm(
          "서버 " +
            endpoint.origin +
            endpoint.pathname +
            " 의 그래프 " +
            graph +
            " 전체를 현재 명시된 문장으로 교체합니다. 계속할까요?",
        )
      )
        return;
      message("연결 중…");
      B(true);
      abort.current = new AbortController();
      let response = await fetch(endpoint, {
        method: write ? "PUT" : "GET",
        headers: write
          ? { "Content-Type": "text/turtle" }
          : { Accept: "text/turtle" },
        body: write ? text : undefined,
        redirect: "error",
        signal: AbortSignal.any([
          abort.current.signal,
          AbortSignal.timeout(15000),
        ]),
      });
      if (!response.ok)
        throw Error(
          "HTTP " +
            response.status +
            " · " +
            (response.status === 404
              ? "데이터셋 또는 그래프가 없습니다."
              : "주소와 접근 권한을 확인하세요."),
        );
      if (write) message("명명 그래프 저장 완료 · HTTP " + response.status);
      else {
        let data = await response.text();
        if (!abort.current.signal.aborted) {
          message("응답 수신 완료");
          await load(new File([data], "Fuseki.ttl"));
        }
      }
    } catch (e) {
      message(
        "요청 실패 · " +
          e.message +
          " · 서버 실행 상태와 CORS 설정을 확인하세요.",
      );
    } finally {
      B(false);
    }
  }
  return (
    <div className="panel">
      <h2>
        <Database />
        Fuseki 명명 그래프
      </h2>
      <label>
        데이터셋 주소
        <input
          value={url}
          disabled={busy}
          onChange={(e) => U(e.target.value)}
        />
      </label>
      <label>
        그래프 IRI
        <input
          value={graph}
          disabled={busy}
          onChange={(e) => G(e.target.value)}
        />
      </label>
      <p>
        불러오기는 현재 편집 내용을 교체합니다. 저장은 선택한 서버 그래프 전체를
        덮어씁니다. 추론 결과는 전송하지 않습니다.
      </p>
      <div className="bar">
        <button className="outline" disabled={busy} onClick={() => sync(false)}>
          <Download />
          서버에서 불러오기
        </button>
        <button className="primary" disabled={busy} onClick={() => sync(true)}>
          <Upload />
          서버에 저장
        </button>
      </div>
      <p role="status">{msg}</p>
      <small>
        Graph Store Protocol · /data?graph=… · 별도 인증 없이 접근할 수 있는
        서버용
      </small>
    </div>
  );
}
async function classify(text, signal) {
  if (
    location.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(location.hostname)
  )
    throw Error(
      "HermiT는 압축을 푼 폴더에서 npm start로 실행한 로컬 서버가 필요합니다.",
    );
  const response = await fetch("/api/reason", {
    method: "POST",
    headers: { "Content-Type": "application/n-triples" },
    body: text,
    signal,
    redirect: "error",
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("추론 서버를 확인하세요. npm start로 실행하세요.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
export function Workbench({
  engine,
  setEngine,
  mode,
  text,
  name,
  load,
  base,
  go,
  query,
  Q,
}) {
  const [result, R] = useState(),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [include, I] = useState(false);
  const abort = useRef(),
    infer = mode === "추론";
  const dl = engine === "hermit";
  const picker = (
    <select
      aria-label="추론 엔진"
      value={engine}
      disabled={busy}
      onChange={(e) => {
        setEngine(e.target.value);
        R(null);
        E("");
      }}
    >
      <option value="rules">브라우저 규칙</option>
      <option value="hermit">HermiT · OWL 2 DL</option>
    </select>
  );
  async function run() {
    const c = (abort.current = new AbortController());
    B(true);
    E("");
    R(null);
    try {
      let input = text;
      if (dl && (infer || include)) {
        const classification = await classify(text, c.signal);
        if (c.signal.aborted) return;
        if (infer) {
          R(classification);
          return;
        }
        if (!classification.consistent)
          throw Error("온톨로지에 모순이 있어 추론 결과를 조회할 수 없습니다.");
        input += "\n" + classification.extra;
      }
      const res = await execute(
        {
          mode: infer ? "infer" : "query",
          text: input,
          query: query ?? prefix + examples[0][1],
          include: include && !dl,
          base,
        },
        c.signal,
      );
      if (!c.signal.aborted) R(res);
    } catch (e) {
      if (!c.signal.aborted) E(e.message);
    } finally {
      if (abort.current === c) B(false);
    }
  }
  useEffect(() => {
    if (infer) run();
    return () => abort.current?.abort();
  }, [engine, text]);
  function pretty(v, j) {
    if (j === 3) return v;
    return (
      <button title={v} onClick={() => go(v)}>
        {name(v)}
      </button>
    );
  }
  function edit(v) {
    Q(v);
    R(null);
    E("");
  }
  if (mode === "Fuseki")
    return (
      <div className="workspace">
        <Fuseki load={load} text={text} />
      </div>
    );
  return (
    <div className="workspace">
      <div className="panel">
        {infer ? (
          <>
            <div className="bar">
              <h2>
                <Network />
                온톨로지 추론
              </h2>
              <div className="grow" />
              <button
                className="outline"
                disabled={busy}
                onClick={() => load(new File([DEMO_TTL], "hermit.ttl"))}
              >
                추론 예제 열기
              </button>
              {picker}
              <button className="outline" onClick={run} disabled={busy}>
                <RefreshCw />
                다시 계산
              </button>
            </div>
            <p>
              {dl
                ? "로컬 Java 서버에서 일관성과 클래스 충족 가능성을 검사하고 개체 유형과 관계를 계산합니다."
                : "상속, 동등 관계, 역속성, 도메인과 범위를 적용합니다. 결과는 원본과 분리됩니다."}
            </p>
          </>
        ) : (
          <>
            <div className="bar">
              <h2>
                <Search />
                SPARQL
              </h2>
              <div className="grow" />
              <select
                aria-label="예제 질의"
                disabled={busy}
                onChange={(e) => {
                  if (e.target.value)
                    edit(prefix + examples[+e.target.value][1]);
                  e.target.value = "";
                }}
              >
                <option value="">예제 질의 선택</option>
                {examples.map(([t], i) => (
                  <option key={t} value={i}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              aria-label="SPARQL 질의"
              spellCheck={false}
              disabled={busy}
              value={query ?? prefix + examples[0][1]}
              onChange={(e) => edit(e.target.value)}
            />
            <div className="bar">
              <label>
                <input
                  type="checkbox"
                  checked={include}
                  disabled={busy}
                  onChange={(e) => {
                    I(e.target.checked);
                    R(null);
                  }}
                />{" "}
                추론 포함
              </label>
              <div className="grow" />
              {include && picker}
              <small>현재 모델 · 로컬 조회</small>
              <button className="primary" disabled={busy} onClick={run}>
                <Play />
                질의 실행
              </button>
            </div>
          </>
        )}
        {busy && (
          <button onClick={() => abort.current.abort()}>실행 중 · 중단</button>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      {result && (
        <div className="panel">
          {infer && (
            <>
              {dl ? (
                result.consistent ? (
                  <>
                    <p className="success">온톨로지 일관성 확인 완료</p>
                    {result.unsatisfiable.length ? (
                      <div className="warning">
                        <strong>
                          개체가 존재할 수 없는 클래스{" "}
                          {result.unsatisfiable.length}개
                        </strong>
                        <p>
                          이 클래스의 정의를 모두 만족하는 개체는 존재할 수
                          없습니다. 클래스 이름을 눌러 공리를 확인하세요.
                        </p>
                        {result.unsatisfiable.map((uri) => (
                          <div key={uri}>
                            <button onClick={() => go(uri)}>
                              {name(uri)} · {uri}
                            </button>
                            <Explain text={text} target={uri} name={name} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p>충족 불가능한 명명 클래스가 없습니다.</p>
                    )}
                  </>
                ) : (
                  <>
                    <h2 className="alert">
                      온톨로지 모순 발견 · 추론 결과를 생성할 수 없습니다.
                    </h2>
                    <Explain text={text} name={name} />
                  </>
                )
              ) : result.issues.length ? (
                <>
                  <h2 className="alert">
                    서로소 클래스 충돌 {result.issues.length}건
                  </h2>
                  <Grid
                    columns={["개체", "클래스 A", "클래스 B"]}
                    rows={result.issues}
                    render={pretty}
                  />
                </>
              ) : (
                <p>서로소 클래스 중복 소속이 발견되지 않았습니다.</p>
              )}
            </>
          )}
          {result.consistent !== false && (
            <>
              <div className="bar">
                <h2>
                  {infer ? "추론된 문장" : "조회 결과"}{" "}
                  <small>{result.count ?? result.rows.length}건</small>
                </h2>
                <div className="grow" />
                {infer ? (
                  <button
                    className="outline"
                    onClick={() =>
                      save(text + "\n" + result.extra, "inferred.ttl")
                    }
                  >
                    <Download />
                    추론 포함 TTL
                  </button>
                ) : (
                  <button
                    className="outline"
                    onClick={() =>
                      save(
                        JSON.stringify(
                          { columns: result.columns, rows: result.rows },
                          null,
                          2,
                        ),
                        "results.json",
                        "application/json",
                      )
                    }
                  >
                    <Download />
                    표시 결과 JSON
                  </button>
                )}
              </div>
              {(result.count ?? result.rows.length) > 1000 && (
                <small>처음 1,000건을 표시합니다.</small>
              )}
              {result.rows.length > 0 && (
                <Grid
                  columns={
                    infer
                      ? ["주어", "관계", "대상", dl ? "결과 유형" : "적용 규칙"]
                      : result.columns
                  }
                  rows={result.rows}
                  render={infer ? pretty : null}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
