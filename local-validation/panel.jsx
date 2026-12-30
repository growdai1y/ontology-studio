import { Database, ShieldCheck, Search } from "lucide-react";
import React, { useState, useMemo } from "react";
import { StorageGuide, describe } from "./StorageGuide.jsx";
import { StudioTriples } from "./triples.js";
const h = React.createElement;
export function LocalValidation({
  text,
  issue,
  onBusy,
  practice = false,
  hasKG = false,
  previewKG,
  onPreview,
  linked,
}) {
  if (!window.javaEngine)
    return h("p", null, "Java 데스크톱에서 모델을 열어 검증하세요.");
  if (!["localhost", "127.0.0.1"].includes(location.hostname))
    return h("p", null, "데스크톱 로컬 실행에서만 검증할 수 있습니다.");
  const [tab, select] = useState(practice ? "guide" : "check");
  const [graph, setGraph] = useState("urn:studio:ontology");
  const [ask, setAsk] = useState(
    "ASK { ?class a <http://www.w3.org/2002/07/owl#Class> }",
  );
  const [shapes, setShapes] =
    useState(`@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
[] a sh:NodeShape ; sh:targetClass owl:Class ;
   sh:property [ sh:path rdfs:label ; sh:minCount 1 ] .`);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const counts = useMemo(() => {
    if (!text) return null;
    try {
      return describe(text);
    } catch (error) {
      return { error: "모델을 읽을 수 없습니다. " + error.message };
    }
  }, [text]);
  const scope = hasKG && (
    <label className="previewScope">
      <input
        type="checkbox"
        checked={previewKG}
        disabled={busy}
        onChange={(e) => onPreview(e.target.checked)}
      />
      가상 주문 KG 포함
    </label>
  );
  if (issue || counts?.error)
    return (
      <div className="cafeLab">
        <div className="labTitle">
          <p role="alert">{issue || counts.error}</p>
          {scope}
        </div>
      </div>
    );
  if (!text)
    return h("p", { role: "status" }, "선택한 모델을 준비하고 있습니다…");
  const input = JSON.stringify({ text, graph, ask, shapes });
  async function run(release, read = false) {
    if (read) {
      setSnapshot(null);
    }
    setBusy(true);
    onBusy?.(true);
    if (!read) setStatus(null);
    try {
      const res = await fetch("/api/local-validation", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          read
            ? { text, graph, view: true }
            : { text, graph, ask, shapes, release },
        ),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error);
      if (read) return setSnapshot({ ...result, text, graph });
      setStatus({
        input,
        message:
          "통과 · " +
          result.triples +
          "개 트리플 · HermiT, SHACL, Fuseki ASK 확인 완료" +
          (result.path
            ? "\n검증본 " +
              result.path +
              "\n매니페스트 SHA-256 " +
              result.manifest
            : ""),
      });
    } catch (error) {
      if (read) return setSnapshot({ text, graph, error: error.message });
      setStatus({ input, message: "검증 실패 · " + error.message });
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }
  function field(label, value, set, rows) {
    return h(
      "label",
      null,
      label,
      h(rows ? "textarea" : "input", {
        value,
        rows,
        disabled: busy,
        style: {
          width: "100%",
          height: rows ? rows * 22 + "px" : "auto",
          fontSize: "13px",
          padding: "8px",
          lineHeight: "19px",
        },
        onChange: (e) => set(e.target.value),
      }),
    );
  }
  const tabs = [
    ["guide", "저장 구조", Database],
    ["view", "데이터 조회", Search],
    ["check", "검증·저장", ShieldCheck],
  ];
  return (
    <div className="cafeLab fusekiLab">
      <div className="labTitle">
        <div>
          <h2>{practice ? "카페 데이터 저장과 조회" : "모델 저장과 조회"}</h2>
          <p className="storageCounts">
            개념 {counts.classes}개 · 개체 {counts.individuals}개 · 트리플{" "}
            {counts.total.toLocaleString("ko-KR")}개
          </p>
        </div>
        {scope}
      </div>
      {!!linked?.length && (
        <small>관계에 필요한 개념 자동 포함 · {linked.join(", ")}</small>
      )}
      <nav className="mapTabs storageNav" aria-label="로컬 Fuseki 메뉴">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            disabled={busy}
            aria-pressed={tab === id}
            onClick={() => {
              if (id === tab) return;
              select(id);
              if (id === "view") run(false, true);
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      {tab === "guide" && (
        <StorageGuide counts={counts} graph={graph} hasKG={hasKG} />
      )}
      {tab === "view" && (
        <section className="labSection">
          <div className="labHeadline">
            <Search />
            <h3>로컬 Fuseki 조회 결과</h3>
            <div className="grow" />
            <button
              className="outline"
              disabled={busy}
              onClick={() => run(false, true)}
            >
              다시 조회
            </button>
          </div>
          <p>
            주어를 누르면 같은 대상의 정보를 모아 볼 수 있습니다.{" "}
            {hasKG && previewKG && "검색창에 ‘주문 1042’를 입력해 보세요."}
          </p>
          {busy ? (
            <p role="status">Fuseki에서 트리플 조회 중…</p>
          ) : snapshot?.text !== text || snapshot?.graph !== graph ? (
            <p role="status">
              모델 또는 그래프가 바뀌었습니다. 다시 조회하세요.
            </p>
          ) : snapshot.error ? (
            <p role="alert">{snapshot.error}</p>
          ) : (
            <StudioTriples snapshot={snapshot} />
          )}
        </section>
      )}
      {tab === "check" && (
        <section className="labSection">
          <div className="labHeadline">
            <ShieldCheck />
            <h3>모델 검증과 로컬 저장</h3>
          </div>
          <p>
            모델에 모순이 있는지, 데이터가 규칙과 조회 조건을 만족하는지
            검사합니다.
          </p>
          <p>
            검증본을 생성하면 검사를 다시 실행하고 통과한 모델과 규칙, 결과를
            검토 폴더의 releases에 저장합니다. 임시 데이터베이스는 작업 후
            삭제됩니다.
          </p>
          <div className="labFiles">
            <button
              className="outline"
              disabled={busy}
              onClick={() => run(false)}
            >
              검증 실행
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(true)}
            >
              검증본 생성
            </button>
          </div>
          <div className="validationResult" role="status">
            {busy
              ? "로컬 검증 중…"
              : status &&
                (status.input === input
                  ? status.message
                  : "모델 또는 조건이 바뀌었습니다. 다시 검증하세요.")}
          </div>
        </section>
      )}
      <details className="labSection storageAdvanced">
        <summary>고급 설정 (IRI · SHACL · SPARQL)</summary>
        <p>
          그래프 이름은 조회와 검증에 모두 적용됩니다. SHACL과 ASK 조건은 검증할
          때만 사용합니다.
        </p>
        {field("명명 그래프 IRI", graph, setGraph)}
        {field(
          "SHACL Core · 기본 규칙은 OWL 클래스의 라벨을 검사합니다",
          shapes,
          setShapes,
          6,
        )}
        {field("SPARQL ASK · 이 그래프에서 참이어야 하는 조건", ask, setAsk, 3)}
        <h3>데이터 조회에 사용하는 SPARQL</h3>
        <pre>{`SELECT ?s ?p ?o WHERE {
  GRAPH <${graph}> { ?s ?p ?o }
}
ORDER BY ?s ?p ?o`}</pre>
        <p>
          SELECT는 주어·술어·목적어를 행으로 반환하고 ASK는 조건의 참과 거짓을
          알려 줍니다. 요청 한도 10 MiB · 조회 한도 50,000개, 결과 32 MiB
        </p>
      </details>
    </div>
  );
}
