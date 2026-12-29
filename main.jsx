import Artifacts from "./artifacts.jsx";
import { FileUp } from "lucide-react";
import { Validation, Imports } from "./extensions.jsx";
import { FileCheck, Link2 } from "lucide-react";
import { execute, Workbench } from "./workbench.jsx";
import React, { useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Parser, Writer, DataFactory } from "n3";
import {
  Boxes,
  Box,
  ArrowRightLeft,
  Braces,
  UserRound,
  MessageSquare,
  Plus,
  X,
  Check,
  Search,
  Download,
  Upload,
  Undo2,
  Redo2,
  Trash2,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Network,
  FileText,
  PenLine,
  ArrowRight,
  Database,
  BookOpen,
} from "lucide-react";
const { namedNode: nn, literal, quad, blankNode } = DataFactory;
const ns = {
  owl: "http://www.w3.org/2002/07/owl#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};
const { owl: o, rdfs: r, rdf: f, xsd: x } = ns,
  T = f + "type",
  L = r + "label",
  C = r + "comment",
  B = "https://example.org/shop#",
  sub = r + "subClassOf",
  sup = r + "subPropertyOf",
  domain = r + "domain",
  range = r + "range";
const tabs = ["클래스", "객체 속성", "데이터 속성", "개체", "주석 속성"],
  icons = [Box, ArrowRightLeft, Braces, UserRound, MessageSquare],
  types = [
    "Class",
    "ObjectProperty",
    "DatatypeProperty",
    "NamedIndividual",
    "AnnotationProperty",
  ].map((k) => o + k);
const prefixes = Object.entries(ns)
  .map(([k, v]) => "@prefix " + k + ": <" + v + "> .")
  .join("\n");
const example =
  prefixes +
  `
@prefix : <https://example.org/shop#> .
<https://example.org/shop> a owl:Ontology .
:Customer a owl:Class; rdfs:label "고객"@ko .
:VIPCustomer a owl:Class; rdfs:label "VIP 고객"@ko; rdfs:subClassOf :Customer .
:Transaction a owl:Class; rdfs:label "거래"@ko .
:Order a owl:Class; rdfs:label "주문"@ko; rdfs:comment "고객이 하나 이상의 상품을 구매하기 위해 생성한 거래입니다."@ko; rdfs:subClassOf :Transaction; owl:disjointWith :Payment .
:Payment a owl:Class; rdfs:label "결제"@ko; rdfs:subClassOf :Transaction .
:Product a owl:Class; rdfs:label "상품"@ko .
:Delivery a owl:Class; rdfs:label "배송"@ko .
:creates a owl:ObjectProperty; rdfs:label "주문 생성"@ko; rdfs:domain :Customer; rdfs:range :Order; owl:inverseOf :placedBy .
:placedBy a owl:ObjectProperty; rdfs:label "주문 고객"@ko; rdfs:domain :Order; rdfs:range :Customer .
:contains a owl:ObjectProperty; rdfs:label "상품 포함"@ko; rdfs:domain :Order; rdfs:range :Product .
:amount a owl:DatatypeProperty; rdfs:label "주문 금액"@ko; rdfs:domain :Order; rdfs:range xsd:decimal .
:order101 a owl:NamedIndividual,:Order; rdfs:label "주문 101"@ko; :amount 42000.0; :placedBy :customer1 .
:customer1 a owl:NamedIndividual,:Customer; rdfs:label "고객 1"@ko .
:source a owl:AnnotationProperty; rdfs:label "요구사항 번호"@ko .
:Order :source "REQ-002" .
`;
const D = ["도메인", domain, 0],
  R = ["범위", range, 0],
  P = ["상위 속성", sup],
  eq = ["동등 속성", o + "equivalentProperty"],
  dis = ["배타 속성", o + "propertyDisjointWith"];
const sections = [
  [
    ["상위 클래스", sub, 0],
    ["동등 클래스", o + "equivalentClass", 0],
    ["서로소 클래스", o + "disjointWith", 0],
    ["소속 개체", T, 3, true],
  ],
  [D, R, ["역속성", o + "inverseOf", 1], P, eq, dis],
  [D, ["범위", range, "datatype"], P, eq, dis],
  [
    ["유형", T, 0],
    ["객체 속성 값", "object", 3],
    ["데이터 속성 값", "data", "literal"],
    ["동일 개체", o + "sameAs", 3],
    ["다른 개체", o + "differentFrom", 3],
  ],
  [D, R, P],
];
const dt = [
  "string",
  "integer",
  "decimal",
  "double",
  "boolean",
  "date",
  "dateTime",
].map((k) => x + k);
const read = (t) => new Parser({ format: "text/turtle" }).parse(t);
const serialize = (q) => new Writer({ format: "N-Triples" }).quadsToString(q);
const triple = (a, p, b) =>
  quad(nn(a), nn(p), typeof b === "string" ? nn(b) : b);
const short = (id) => {
  for (let [k, v] of Object.entries(ns))
    if (id.startsWith(v)) return k + ":" + id.slice(v.length);
  return id.split(/[#/]/).pop() || id;
};
let key = "owl-editor-v2",
  session = {};
function start() {
  try {
    let d = JSON.parse(localStorage.getItem(key));
    if (d) return { ...d, q: read(d.q) };
  } catch {}
  if (session.id)
    return { q: read(session.ttl), title: session.title, base: session.base };
  return { q: read(example), title: "커머스 온톨로지", base: B };
}
function App() {
  const [draft, setDraft] = useState(() =>
    session.facts
      ? {
          facts: session.facts,
          missed: [],
          files: [session.title],
          count: session.facts.length,
          review: true,
        }
      : { facts: [], missed: [], files: [] },
  );
  const [shapes, editShapes] = useState(SHAPES);
  const [engine, setEngine] = useState("rules");
  const [mode, view] = useState(session.facts ? "산출물" : ""),
    [query, Q] = useState(),
    [model, set] = useState(start),
    { q, title, base } = model,
    [sel, setSel] = useState([0, B + "Order"]),
    [search, filter] = useState(""),
    [fold, F] = useState([]),
    [modal, M] = useState(null),
    [history, H] = useState([[], []]),
    [saved, S] = useState(true),
    file = useRef();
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
    id = ids.includes(id0) ? id0 : ids[0],
    Icon = icons[k],
    parent = k === 0 ? sub : k === 3 ? null : sup;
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
  function persist(m) {
    set(m);
    try {
      localStorage.setItem(key, JSON.stringify({ ...m, q: serialize(m.q) }));
      S(true);
    } catch {
      S(false);
    }
  }
  function commit(next, attrs = {}) {
    H([[...history[0].slice(-39), [model, sel]], []]);
    persist({ ...model, ...attrs, q: next });
    view("");
    M(null);
  }
  function back(i) {
    view("");
    let h = history.map((l) => l.slice()),
      [m, s] = h[i].pop();
    h[1 - i].push([model, sel]);
    H(h);
    persist(m);
    setSel(s);
    filter("");
    F([]);
  }
  async function saveToFolder() {
    if (!q.length) return alert("먼저 후보를 선택하고 현재 모델에 반영하세요.");
    if (!confirm("현재 모델을 검토 폴더에 새 TTL 파일로 저장할까요?")) return;
    try {
      const response = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: serialize(q) }),
      });
      const data = await response.json();
      alert(response.ok ? "저장 완료 · " + data.file : data.error);
    } catch {
      alert("저장 실패 · 서버 연결을 확인하세요.");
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
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function readFile(file) {
    let text = await file.text();
    if (
      /\.(rdf|xml|owl)$/i.test(file.name) &&
      /^\s*<(?:\?xml|[\w.-]+:RDF|RDF\s|[\w.-]+:[\w.-]+\s)/.test(text)
    )
      text = (await execute({ mode: "xml", text })).text;
    return read(text);
  }
  async function load(file) {
    if (!file) return;
    try {
      let next = await readFile(file);
      const a = next.find(
        (v) =>
          v.subject.termType === "NamedNode" &&
          v.predicate.value === T &&
          types.includes(v.object.value),
      );
      const imports = next.find((v) => v.predicate.value === o + "imports");
      if (!a && !imports)
        throw Error("명시적으로 선언된 OWL 엔티티가 없습니다.");
      const uri = (a || imports).subject.value;
      if (
        confirm("현재 온톨로지를 교체할까요? 실행 취소로 돌아갈 수 있습니다.")
      ) {
        commit(next, {
          base:
            uri.slice(
              0,
              Math.max(uri.lastIndexOf("/"), uri.lastIndexOf("#")) + 1,
            ) || B,
          title: file.name,
        });
        if (a) go(uri, types.indexOf(a.object.value));
        else go("", 0);
        if (imports) view("Imports");
      }
    } catch (e) {
      alert(e.message);
    }
  }
  function create(i = k, par) {
    M({ title: tabs[i] + " 추가", i, par });
  }
  function submit(e) {
    e.preventDefault();
    let d = Object.fromEntries(new FormData(e.target)),
      { i, par, prop, reverse, old } = modal;
    if (modal.restriction) {
      let b = blankNode(),
        a = nn(id);
      commit([
        ...q,
        quad(a, nn(sub), b),
        quad(b, nn(T), nn(o + "Restriction")),
        quad(b, nn(o + "onProperty"), nn(d.property)),
        quad(b, nn(d.kind), nn(d.target)),
      ]);
      return;
    }
    if (modal.fresh) {
      if (!/^https?:\/\/[^\s<>"{}|^\\]+[#/]$/.test(d.base))
        return alert("HTTP(S) 주소를 # 또는 / 로 끝내세요.");
      commit([triple(d.base.slice(0, -1), T, o + "Ontology")], {
        base: d.base,
        title: d.title,
      });
      go("", 0);
      return;
    }
    if (i != null) {
      let uri = base + d.local;
      if (entities.flat().includes(uri)) return alert("같은 IRI가 있습니다.");
      let add = [
        triple(uri, T, types[i]),
        triple(uri, L, literal(d.name, "ko")),
      ];
      if (par) add.push(triple(uri, i === 3 ? T : parent, par));
      commit([...q, ...add]);
      go(uri, i);
      return;
    }
    let p = d.prop || prop,
      b = d.target;
    if (d.value !== undefined) {
      if (d.lang && !/^[a-z]+(-[a-z0-9]+)*$/i.test(d.lang))
        return alert("언어 태그를 확인하세요.");
      b = literal(d.value, d.lang || nn(d.dt || x + "string"));
    }
    let value = reverse ? triple(b, p, id) : triple(id, p, b);
    if (q.some((v) => v !== old && v.equals(value)))
      return alert("이미 등록된 문장입니다.");
    commit(old ? q.map((v) => (v === old ? value : v)) : [...q, value]);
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
  function expression(b) {
    let parts = q.filter((v) => v.subject.equals(b)),
      prop = parts.find((v) => v.predicate.value === o + "onProperty"),
      value = parts.find((v) =>
        [o + "someValuesFrom", o + "allValuesFrom"].includes(v.predicate.value),
      );
    return prop && value ? (
      <span>
        {name(prop.object.value)}{" "}
        <code>
          {value.predicate.value === o + "someValuesFrom" ? "some" : "only"}
        </code>{" "}
        {name(value.object.value)}
      </span>
    ) : (
      <small>익명 표현식 · {b.value}</small>
    );
  }
  function discard(v) {
    let next = q.filter((t) => t !== v);
    if (
      v.object.termType === "BlankNode" &&
      !next.some((t) => t.object.equals(v.object))
    )
      next = next.filter((t) => !t.subject.equals(v.object));
    commit(next);
  }
  function block([title, prop, target = k, reverse = false]) {
    let annotation = prop === "annotation",
      props = annotation
        ? [L, C, ...entities[4]]
        : prop === "data"
          ? entities[2]
          : prop === "object"
            ? entities[1]
            : null;
    const matches = (reverse ? refs : own).filter(
      (v) =>
        (props
          ? props.includes(v.predicate.value)
          : v.predicate.value === prop) &&
        !(prop === T && !reverse && types.includes(v.object.value)),
    );
    function open(old) {
      M({ title, prop, props, target, reverse, old, annotation });
    }
    return (
      <div className="block" key={title}>
        <h3>
          {title}
          <small>{matches.length}</small>
          <div className="grow" />
          {prop === sub && (
            <button
              onClick={() => M({ title: "객체 속성 제약", restriction: true })}
            >
              제약 추가
            </button>
          )}
          {reverse && <button onClick={() => create(3, id)}>새 개체</button>}
          <button title={title + " 추가"} onClick={() => open()}>
            <Plus />
          </button>
        </h3>
        {matches.map((v, i) => {
          let obj = reverse ? v.subject : v.object,
            l = obj.termType === "Literal";
          return (
            <div className="line" key={i}>
              {props && <code>{name(v.predicate.value)}</code>}
              {l ? (
                <span>
                  {obj.value}{" "}
                  <small>{obj.language || short(obj.datatype.value)}</small>
                </span>
              ) : obj.termType === "BlankNode" ? (
                expression(obj)
              ) : (
                link(obj.value)
              )}
              <div className="grow" />
              {obj.termType !== "BlankNode" && l === (target === "literal") && (
                <button title={title + " 수정"} onClick={() => open(v)}>
                  <PenLine />
                </button>
              )}
              <button title={title + " 삭제"} onClick={() => discard(v)}>
                <X />
              </button>
            </div>
          );
        })}
        {!matches.length && (
          <button className="empty" onClick={() => open()}>
            + {title} 추가
          </button>
        )}
      </div>
    );
  }
  const old = modal?.old,
    obj = modal?.reverse ? old?.subject : old?.object,
    options = modal?.target === "datatype" ? dt : entities[modal?.target] || [],
    choices = (l, val) =>
      [...new Set([...l, ...(val ? [val] : [])])].map((a) => (
        <option key={a} value={a}>
          {name(a)} · {short(a)}
        </option>
      ));
  return (
    <>
      <header>
        <strong>
          <Boxes /> Onto Studio
        </strong>
        <span>{title}</span>
        <div className="grow" />
        <small>
          {saved ? "로컬 작업 공간" : "저장 실패 · 파일로 저장하세요"}
        </small>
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
          title="새 온톨로지"
          onClick={() => M({ fresh: true, title: "새 온톨로지" })}
        >
          <FolderPlus />새 파일
        </button>
        <input
          hidden
          type="file"
          accept=".ttl,.nt,.rdf,.owl,.xml"
          ref={file}
          onChange={(e) => {
            load(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <button onClick={() => file.current.click()}>
          <Upload />
          열기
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
        {["추론", "SPARQL", "Fuseki", "SHACL", "Imports"].map((t, j) => {
          let I = [Network, Search, Database, FileCheck, Link2][j];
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
        <button
          className={mode === "산출물" ? "on" : ""}
          onClick={() => view("산출물")}
        >
          <FileUp />
          산출물
        </button>
      </nav>
      {mode === "산출물" ? (
        <Artifacts {...{ q, base, name, commit, go, draft, setDraft }} />
      ) : mode === "Imports" ? (
        <Imports
          key={title + history[0].length}
          q={q}
          readFile={readFile}
          merge={(next) => {
            commit(next);
            go("", 0);
          }}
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
          load={load}
          query={query}
          Q={Q}
        />
      ) : (
        <main>
          <aside>
            <h2>
              {tabs[k]} {k === 3 ? "목록" : "계층"}
              <div className="grow" />
              <button title={tabs[k] + " 추가"} onClick={() => create()}>
                <Plus />
              </button>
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
              {k !== 3 && !search && (
                <h4>
                  <ChevronDown />
                  <Boxes />
                  {
                    [
                      "owl:Thing",
                      "owl:topObjectProperty",
                      "owl:topDataProperty",
                      "",
                      "주석 속성",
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
            <button className="outline" onClick={() => create()}>
              <Plus />
              {tabs[k]} 추가
            </button>
          </aside>
          {!id ? (
            <section>
              <h2>등록된 {tabs[k]} 없음</h2>
              <button onClick={() => create()}>
                <Plus />
                {tabs[k]} 추가
              </button>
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
                  {parent && (
                    <button className="outline" onClick={() => create(k, id)}>
                      <Plus />
                      하위 {tabs[k]}
                    </button>
                  )}
                  <button
                    title="엔티티 삭제"
                    onClick={() => {
                      if (confirm(name(id) + " 및 관련 RDF 문장을 삭제할까요?"))
                        commit(
                          q.filter(
                            (v) =>
                              ![v.subject, v.predicate, v.object].some(
                                (a) =>
                                  a.termType === "NamedNode" && a.value === id,
                              ),
                          ),
                        );
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
                <h2>
                  <MessageSquare />
                  주석
                </h2>
                {block(["라벨 및 설명", "annotation", "literal"])}
                <h2>
                  <BookOpen />
                  공리 <small>Description</small>
                </h2>
                {sections[k].map(block)}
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
      <footer>
        <Database />
        {q.length}개 RDF 문장 <span>•</span> 원본 모델
        <div className="grow" />
        OWL · Turtle
      </footer>
      {modal && (
        <div className="veil">
          <form onSubmit={submit}>
            <h2>
              {modal.title}
              <div className="grow" />
              <button type="button" onClick={() => M(null)}>
                <X />
              </button>
            </h2>
            {modal.restriction ? (
              <>
                <label>
                  객체 속성
                  <select name="property" required>
                    {choices(entities[1])}
                  </select>
                  {!entities[1].length && "먼저 객체 속성을 등록하세요."}
                </label>
                <label>
                  조건
                  <select name="kind">
                    <option value={o + "someValuesFrom"}>
                      some · 하나 이상이 해당 클래스에 속함
                    </option>
                    <option value={o + "allValuesFrom"}>
                      only · 모든 값이 해당 클래스에 속함
                    </option>
                  </select>
                </label>
                <label>
                  대상 클래스
                  <select required name="target">
                    {choices(entities[0])}
                  </select>
                </label>
              </>
            ) : modal.fresh ? (
              <>
                <label>
                  온톨로지 이름
                  <input name="title" required />
                </label>
                <label>
                  기본 IRI
                  <input
                    name="base"
                    defaultValue="https://example.org/model#"
                    required
                  />
                </label>
              </>
            ) : modal.i != null ? (
              <>
                {modal.par && (
                  <p>
                    {modal.i === 3 ? "유형" : "상위 항목"} · {name(modal.par)}
                  </p>
                )}
                <label>
                  표시 이름
                  <input autoFocus name="name" required />
                </label>
                <label>
                  로컬 ID
                  <input
                    name="local"
                    pattern="[A-Za-z_][A-Za-z0-9_.\-]*"
                    required
                  />
                </label>
                <small>{base}</small>
              </>
            ) : (
              <>
                {modal.props && (
                  <label>
                    속성
                    <select
                      name="prop"
                      required
                      defaultValue={old?.predicate.value}
                    >
                      {choices(modal.props)}
                    </select>
                    {!modal.props.length && "먼저 속성을 등록하세요."}
                  </label>
                )}
                {modal.target === "literal" ? (
                  <>
                    <label>
                      값
                      <textarea
                        name="value"
                        defaultValue={obj?.value}
                        required
                      />
                    </label>
                    {modal.annotation && (
                      <label>
                        언어 태그
                        <input
                          name="lang"
                          defaultValue={obj?.language ?? "ko"}
                        />
                      </label>
                    )}
                    <label>
                      데이터 타입{modal.annotation ? " (언어 태그 우선)" : ""}
                      <select
                        name="dt"
                        defaultValue={
                          obj?.language ? x + "string" : obj?.datatype?.value
                        }
                      >
                        {choices(
                          dt,
                          obj?.language ? null : obj?.datatype?.value,
                        )}
                      </select>
                    </label>
                  </>
                ) : (
                  <label>
                    대상
                    <select required name="target" defaultValue={obj?.value}>
                      {choices(options, obj?.value)}
                    </select>
                    {!options.length && "먼저 대상 엔티티를 등록하세요."}
                  </label>
                )}
              </>
            )}
            <button className="primary">
              <Check />
              저장
            </button>
          </form>
        </div>
      )}
    </>
  );
}
async function launch() {
  if (window.javaEngine) {
    try {
      session = await (await fetch("/api/session")).json();
      if (session.id) key += "-" + session.id;
    } catch {
      document.getElementById("root").textContent =
        "Java 서버에 연결할 수 없습니다.";
      return;
    }
  }
  createRoot(document.getElementById("root")).render(<App />);
}
launch();
