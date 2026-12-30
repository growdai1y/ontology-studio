import { TimingReport } from "./timing.jsx";
import { syncProject } from "./ProjectPanel.jsx";
import { api as projectApi } from "./ProjectKG.jsx";
import Intake from "./intake.jsx";
import Artifacts, { ModelGraph } from "./artifacts.jsx";
import { Validation } from "./extensions.jsx";
import { execute, Workbench } from "./workbench.jsx";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Parser, Writer } from "n3";
import { source } from "./extract.mjs";
import {
  Boxes,
  Box,
  ArrowRightLeft,
  Braces,
  Search,
  Download,
  Undo2,
  Redo2,
  ChevronDown,
  ChevronRight,
  Network,
  FileText,
  PenLine,
  ArrowRight,
  Database,
  BookOpen,
  FileCheck,
} from "lucide-react";
const ns = {
  owl: "http://www.w3.org/2002/07/owl#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};
const { owl: o, rdfs: r, rdf: f } = ns,
  T = f + "type",
  L = r + "label",
  C = r + "comment",
  sub = r + "subClassOf",
  domain = r + "domain",
  range = r + "range";
const tabs = ["클래스", "객체 속성", "데이터 속성"],
  icons = [Box, ArrowRightLeft, Braces],
  types = ["Class", "ObjectProperty", "DatatypeProperty"].map((k) => o + k);
const sections = [
  [["상위 클래스", sub]],
  [
    ["정의역", domain],
    ["범위", range],
  ],
  [
    ["정의역", domain],
    ["자료형", range],
  ],
];
const read = (t) => new Parser({ format: "text/turtle" }).parse(t);
const serialize = (q) => new Writer({ format: "N-Triples" }).quadsToString(q);
const short = (id) => {
  for (let [k, v] of Object.entries(ns))
    if (id.startsWith(v)) return k + ":" + id.slice(v.length);
  return id.split(/[#/]/).pop() || id;
};
let session = {};
// If a schema-only revision was reopened, carry its term corrections into
// the optional original KG when returning to the draft.
function graphForRevision(kg, original, rows) {
  if (!kg || !rows) return kg;
  const names = new Map();
  original.forEach((v, i) => {
    if (v.kind !== "subclass") names.set(v.kind + ":" + v.name, rows[i].name);
  });
  const rename = (items, kind, key) =>
    items.map((item) => ({
      ...item,
      [key]: names.get(kind + ":" + item[key]) ?? item[key],
    }));
  return {
    nodes: rename(kg.nodes, "class", "type"),
    edges: rename(kg.edges, "relation", "property"),
    values: rename(kg.values, "data", "property"),
  };
}
function App() {
  const base = session.base || "https://example.org/generated#";
  const [draft, setDraft] = useState(() => ({
    kg:
      session.savedKg ||
      graphForRevision(
        session.kg,
        session.facts,
        session.saved || session.projectFacts,
      ),
    originalKG: session.kg,
    includeKG: !!session.savedKg,
    facts:
      session.saved ||
      session.projectFacts ||
      (session.facts || []).map((v) => ({ ...v, selected: true })),
    original: session.facts || [],
    files: session.title ? [session.title] : [],
  }));
  const [model, set] = useState(() =>
    session.saved
      ? { q: read(session.ttl), facts: session.saved, kg: session.savedKg }
      : null,
  );
  const [reviewing, review] = useState(!model);
  const [focus, focusRow] = useState(0);
  const title = draft.files.join(" · ") || "AI 온톨로지";
  const [shapes, editShapes] = useState("");
  const [saved, markSaved] = useState(session.saved);
  const [engine, setEngine] = useState("rules");
  const [mode, view] = useState("graph"),
    [query, Q] = useState(),
    q = model?.q || [],
    [sel, setSel] = useState([0, ""]),
    [search, filter] = useState(""),
    [fold, F] = useState([]),
    [history, H] = useState([[], []]);
  React.useEffect(() => {
    if (!model || saved === model.facts) return;
    function warn(event) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [model, saved]);
  const entities = types.map((t) => [
    ...new Set(
      q
        .filter(
          (v) =>
            v.predicate.value === T &&
            v.object.value === t &&
            v.subject.termType === "NamedNode",
        )
        .map((v) => v.subject.value),
    ),
  ]);
  const [k, id0] = sel,
    ids = entities[k],
    id = ids.includes(id0) ? id0 : ids[0] || "",
    Icon = icons[k],
    parent = k === 0 ? sub : null;
  const own = q.filter((v) => v.subject.value === id),
    refs = q.filter(
      (v) =>
        (v.object.termType === "NamedNode" && v.object.value === id) ||
        v.predicate.value === id,
    );
  const labels = new Map(
      q
        .filter((v) => v.predicate.value === L)
        .map((v) => [v.subject.value, v.object.value]),
    ),
    name = (a) => labels.get(a) || short(a);
  function go(a, i = entities.findIndex((l) => l.includes(a))) {
    if (i < 0) return;
    view("");
    setSel([i, a]);
    filter("");
    F([]);
    return true;
  }
  function commit(next, input, file) {
    const rows = input.slice();
    if (model) H([[...history[0].slice(-39), model], []]);
    set({ file, q: next, facts: rows, kg: draft.includeKG ? draft.kg : null });
    setDraft({ ...draft, facts: rows });
    if (file) markSaved(rows);
    const first = rows.find((v) => v.selected);
    const firstLabel = first.kind === "class" ? first.name : first.subject;
    go(
      next.find((v) => v.predicate.value === L && v.object.value === firstLabel)
        ?.subject.value,
      0,
    );
    view("graph");
    review(false);
  }
  function back(i) {
    const h = history.map((list) => list.slice());
    const previous = h[i].pop();
    h[1 - i].push(model);
    H(h);
    set(previous);
    setDraft({
      ...draft,
      facts: previous.facts,
      kg:
        previous.kg ||
        graphForRevision(draft.originalKG, draft.original, previous.facts),
      includeKG: !!previous.kg,
    });
    view("graph");
  }
  function revise(index = 0) {
    focusRow(index);
    review(true);
  }
  async function saveToFolder() {
    if (!confirm("현재 모델을 검토 폴더에 새 TTL 파일로 저장할까요?")) return;
    try {
      if (
        session.indexed &&
        !session.practiceSession &&
        !["practice", "reference"].includes(session.source)
      )
        await syncProject(model.facts, await projectApi("stats"));
      const response = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facts: model.facts, kg: model.kg }),
      });
      const data = await response.json();
      if (response.ok) markSaved(model.facts);
      alert(response.ok ? "저장 완료 · " + data.file : data.error);
    } catch (error) {
      alert(error.message || "저장 실패 · 서버 연결을 확인하세요.");
    }
  }
  async function download(xml = false) {
    let output = serialize(q);
    if (xml) {
      try {
        output = (await execute({ mode: "exportXML", text: output })).text;
      } catch (e) {
        alert(e.message);
        return;
      }
    }
    let a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([output], { type: xml ? "application/rdf+xml" : "text/turtle" }),
    );
    a.download = title + (xml ? ".rdf" : ".ttl");
    a.click();
    if (!xml && !session.facts) markSaved(model.facts);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function link(a) {
    let i = entities.findIndex((l) => l.includes(a)),
      I = icons[i] || Box;
    return (
      <button
        type="button"
        className="link"
        disabled={i < 0}
        onClick={() => go(a)}
        title={a}
      >
        <I className={"c" + i} />
        {name(a)}
      </button>
    );
  }
  let visited = new Set(),
    children = new Map(),
    hasParent = new Set();
  for (let v of q)
    if (
      v.predicate.value === parent &&
      ids.includes(v.subject.value) &&
      ids.includes(v.object.value)
    ) {
      let a = v.object.value;
      children.set(a, [...(children.get(a) || []), v.subject.value]);
      hasParent.add(v.subject.value);
    }
  function row(a, depth = 0, path = []) {
    if (path.includes(a)) return;
    let repeat = visited.has(a);
    visited.add(a);
    let kids = repeat ? [] : children.get(a) || [],
      closed = fold.includes(a);
    return (
      <React.Fragment key={a}>
        <div
          className={"row " + (a === id ? "chosen" : "")}
          style={{ paddingLeft: 8 + depth * 17 }}
        >
          {kids.length && !search ? (
            <button
              aria-label="펼치기 또는 접기"
              onClick={() =>
                F(closed ? fold.filter((v) => v !== a) : [...fold, a])
              }
            >
              {closed ? <ChevronRight /> : <ChevronDown />}
            </button>
          ) : (
            <span />
          )}
          <button onClick={() => setSel([k, a])}>
            <Icon className={"c" + k} />
            {name(a)}
          </button>
        </div>
        {!search &&
          kids.map((b) => {
            let result = row(b, depth + 1, [...path, a]);
            return closed ? null : result;
          })}
      </React.Fragment>
    );
  }
  function block([title, prop]) {
    const matches = own.filter((v) => v.predicate.value === prop);
    if (!matches.length) return null;
    return (
      <div className="block" key={title}>
        <h3>{title}</h3>
        {matches.map((v, i) => (
          <div className="line" key={i}>
            {v.object.termType === "Literal"
              ? v.object.value
              : link(v.object.value)}
          </div>
        ))}
      </div>
    );
  }
  async function restart() {
    if (
      !confirm(
        "현재 검토를 닫고 다른 산출물을 불러올까요? 저장하지 않은 변경은 사라집니다.",
      )
    )
      return;
    if (window.javaEngine) {
      const response = await fetch("/api/new", { method: "POST", body: "{}" });
      if (!response.ok)
        return alert("진행 중인 작업이 끝난 뒤 다시 시도하세요.");
    }
    location.reload();
  }
  const brand = (
    <strong className="studioBrand">
      <Boxes />
      Ontology Studio <small>1.6.2</small>
    </strong>
  );
  if (!draft.facts.length)
    return (
      <>
        <header className="studioHeader">
          {brand}
          <div className="grow" />
          <span>
            생성 모델{" "}
            <b>
              {session.practiceJob
                ? "AI · Practice"
                : session.conversation
                  ? "AI · 현재 대화"
                  : "Codex"}
            </b>
          </span>
        </header>
        <Intake {...{ base, setDraft, session }} />
      </>
    );
  if (reviewing)
    return (
      <>
        <header>
          {brand}
          <span className="draftLabel">
            {(session.source || draft.source) === "reference"
              ? "Practice · 예시 답안"
              : session.practiceSession ||
                  (session.source || draft.source) === "practice"
                ? "Practice · AI 생성"
                : title}
          </span>
          {session.timing?.mode === "reuse" && (
            <span className="draftLabel">이전 AI 초안 재사용</span>
          )}
          <TimingReport timing={session.timing} />
          {!model && (
            <>
              <div className="grow" />
              <button onClick={restart}>다른 산출물로 시작</button>
            </>
          )}
          {model && (
            <>
              <div className="grow" />
              <button
                onClick={() => {
                  setDraft({
                    ...draft,
                    facts: model.facts,
                    kg:
                      model.kg ||
                      graphForRevision(
                        draft.originalKG,
                        draft.original,
                        model.facts,
                      ),
                    includeKG: !!model.kg,
                  });
                  review(false);
                }}
              >
                수정 취소
              </button>
            </>
          )}
        </header>
        <Artifacts
          {...{
            base,
            commit,
            draft,
            setDraft,
            session,
            focus,
            focusRow,
            model,
          }}
        />
      </>
    );
  const related = model.facts.findIndex(
    (v) =>
      v.selected &&
      ((k === 0 && v.kind === "class") ||
        (k === 1 && v.kind === "relation") ||
        (k === 2 && v.kind === "data")) &&
      v.name.trim() === name(id),
  );
  const refIndex = model.facts.findIndex(
    (v) =>
      v.selected &&
      (v.subject === name(id) || (v.kind !== "data" && v.object === name(id))),
  );
  return (
    <>
      <header className="modelHeader">
        {brand}
        <span>{title}</span>
        <small>{saved === model.facts ? "저장됨" : "저장 전"}</small>
        <div className="grow" />
        <button onClick={restart}>새 분석</button>
        <button onClick={() => revise()}>
          <PenLine />
          모델 수정
        </button>
        <button
          title="실행 취소"
          disabled={!history[0].length}
          onClick={() => back(0)}
        >
          <Undo2 />
        </button>
        <button
          title="다시 실행"
          disabled={!history[1].length}
          onClick={() => back(1)}
        >
          <Redo2 />
        </button>
        <button
          className="xmlsave"
          onClick={() => download(true)}
          title="RDF/XML 저장"
        >
          RDF/XML
        </button>
        {session.facts && (
          <button className="primary" onClick={saveToFolder}>
            검토 폴더에 저장
          </button>
        )}
        <button
          className={session.facts ? "" : "primary"}
          onClick={() => download()}
        >
          <Download />
          TTL 저장
        </button>
      </header>
      <nav>
        <button
          className={mode === "graph" ? "on" : ""}
          onClick={() => view("graph")}
        >
          <Network />
          그래프
        </button>
        {tabs.map((t, i) => {
          let I = icons[i];
          return (
            <button
              key={i}
              className={!mode && i === k ? "on" : ""}
              onClick={() => go(entities[i][0], i)}
            >
              <I className={"c" + i} />
              {t}
              <small>{entities[i].length}</small>
            </button>
          );
        })}
        {["추론", "SPARQL", "로컬 검증", "SHACL"].map((t, j) => {
          let I = [Network, Search, Database, FileCheck][j];
          return (
            <button
              key={t}
              className={mode === t ? "on" : ""}
              onClick={() => view(t)}
            >
              <I />
              {t}
            </button>
          );
        })}
      </nav>
      {mode === "graph" ? (
        <ModelGraph
          indexed={session.indexed}
          session={session}
          ttl={serialize(q)}
          practiceSession={session.practiceSession}
          focus={focus}
          model={model}
          source={session.source || draft.source}
          revise={revise}
        />
      ) : mode === "SHACL" ? (
        <Validation
          go={go}
          name={name}
          text={serialize(q)}
          shapes={shapes}
          editShapes={editShapes}
        />
      ) : mode ? (
        <Workbench
          engine={engine}
          setEngine={setEngine}
          key={mode + history[0].length + title}
          mode={mode}
          text={serialize(q)}
          name={name}
          go={go}
          base={base}
          query={query}
          Q={Q}
        />
      ) : (
        <main>
          <aside>
            <h2>
              {tabs[k]} {k === 0 ? "계층" : "목록"}
              <div className="grow" />
            </h2>
            <label className="search">
              <Search />
              <input
                value={search}
                placeholder="이름 또는 IRI 검색"
                onChange={(e) => filter(e.target.value)}
              />
            </label>
            <div className="tree">
              {!search && (
                <h4>
                  <ChevronDown />
                  <Boxes />
                  {
                    [
                      "owl:Thing",
                      "owl:topObjectProperty",
                      "owl:topDataProperty",
                    ][k]
                  }
                </h4>
              )}
              {search ? (
                ids
                  .filter((a) =>
                    (a + " " + name(a))
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((a) => row(a))
              ) : (
                <>
                  {ids.filter((a) => !hasParent.has(a)).map((a) => row(a))}
                  {ids.map((a) => !visited.has(a) && row(a))}
                </>
              )}
            </div>
          </aside>
          {!id ? (
            <section>
              <h2>등록된 {tabs[k]} 없음</h2>
            </section>
          ) : (
            <>
              <section>
                <div className="heading">
                  <div className={"badge c" + k}>
                    <Icon />
                  </div>
                  <div>
                    <h1>{name(id)}</h1>
                    <small>{id}</small>
                  </div>
                  <div className="grow" />
                  <button
                    className="outline"
                    onClick={() =>
                      revise(related >= 0 ? related : Math.max(refIndex, 0))
                    }
                  >
                    <PenLine />
                    {session.practiceSession ||
                    ["practice", "reference"].includes(
                      session.source || draft.source,
                    )
                      ? "그래프에서 수정"
                      : "검토표에서 수정"}
                  </button>
                </div>
                <h2>
                  <BookOpen />
                  모델 정의
                </h2>
                {block(["설명", C])}
                {sections[k].map(block)}
                {block(["원문 근거", source])}
                {!own.some((v) => v.predicate.value === source) && (
                  <p>
                    선택한 관계나 속성에 필요한 클래스입니다. 사용처에서 근거를
                    확인하세요.
                  </p>
                )}
              </section>
              <aside className="right">
                <h2>
                  <Network />
                  사용처 <small>{refs.length}</small>
                </h2>
                {refs.map((v, i) => (
                  <div key={i} className="ref">
                    {link(v.subject.value)}
                    <div>
                      <ArrowRight />
                      {name(v.predicate.value)} ·{" "}
                      {v.object.termType === "Literal"
                        ? v.object.value
                        : name(v.object.value)}
                    </div>
                  </div>
                ))}
                {!refs.length && (
                  <small>이 항목을 참조하는 문장이 없습니다.</small>
                )}
                <h2>
                  <FileText />
                  RDF 원문
                </h2>
                <pre>{serialize(own)}</pre>
              </aside>
            </>
          )}
        </main>
      )}
      {mode !== "graph" && (
        <footer>
          <Database />
          {q.length}개 RDF 문장 <span>•</span> AI 초안에서 선택한{" "}
          {model.facts.filter((v) => v.selected).length}건
          <div className="grow" />
          OWL · Turtle
        </footer>
      )}
    </>
  );
}
async function launch() {
  if (window.javaEngine) {
    try {
      const response = await fetch("/api/session");
      if (!response.ok) throw Error("HTTP " + response.status);
      session = await response.json();
    } catch {
      document.getElementById("root").textContent =
        "Java 서버에 연결할 수 없습니다.";
      return;
    }
  }
  const root = createRoot(document.getElementById("root"));
  root.render(<App />);
  if (session.waiting) {
    const check = async () => {
      try {
        const response = await fetch("/api/session");
        if (!response.ok) throw Error("HTTP " + response.status);
        const current = await response.json();
        if (current.facts) return location.reload();
        if (current.error) throw Error(current.error);
        if (
          current.practiceJob &&
          (current.practiceJob.phase !== session.practiceJob?.phase ||
            current.practiceJob.started !== session.practiceJob?.started)
        ) {
          session = current;
          root.render(<App />);
        }
        const status = document.getElementById("waiting");
        if (status) status.textContent = "";
      } catch (e) {
        const status = document.getElementById("waiting");
        if (status) status.textContent = "패널 연결을 확인하세요. " + e.message;
      }
      setTimeout(check, 1500);
    };
    setTimeout(check, 1500);
  }
}
launch();
