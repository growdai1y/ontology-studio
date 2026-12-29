import React, { useState as state, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Box,
  Boxes,
  ShoppingBag,
  Users,
  Package,
  CreditCard,
  Truck,
  Crown,
  Tags,
  ChevronDown,
  ChevronRight,
  Plus,
  Minus,
  Maximize,
  Search,
  Upload,
  Download,
  Network,
  List,
  Check,
  Undo2,
  Redo2,
  Link2,
  Trash2,
  X,
  FileText,
  CloudCheck,
  ClipboardCheck,
  ArrowRight,
  MousePointer2,
  Hand,
  PanelLeft,
  Settings2,
} from "lucide-react";
import { Parser } from "n3";
const symbols = [
    Users,
    Crown,
    ShoppingBag,
    Package,
    Tags,
    CreditCard,
    Truck,
    Box,
  ],
  colors = [
    "#8053db",
    "#8053db",
    "#306af4",
    "#069980",
    "#069980",
    "#df8215",
    "#db558d",
    "#426be7",
  ];
const sample = {
  title: "커머스 온톨로지",
  nodes: [
    ["Customer", "고객", 110, 290, "상품을 주문하는 개인 또는 법인"],
    ["VIPCustomer", "VIP 고객", 110, 490, "우수 고객 등급을 부여받은 고객"],
    ["Order", "주문", 360, 290, "고객이 상품 구매를 요청한 거래 단위입니다."],
    ["Product", "상품", 610, 290, "고객이 구매할 수 있는 판매 대상"],
    ["Category", "카테고리", 610, 90, "상품을 구분하는 분류 체계"],
    ["Payment", "결제", 360, 90, "주문 금액을 지불하는 거래"],
    ["Delivery", "배송", 360, 490, "주문 상품을 고객에게 전달하는 과정"],
  ].map(([id, name, x, y, desc], i) => ({
    id,
    name,
    x,
    y,
    desc,
    i,
    source: "주문관리 요구사항정의서 · REQ-00" + (i + 1),
    approved: [0, 3, 4, 5].includes(i),
  })),
  edges: [
    [0, 2, "주문 생성", "createsOrder"],
    [1, 0, "상속", "subClassOf"],
    [2, 3, "상품 포함", "containsProduct"],
    [3, 4, "분류", "inCategory"],
    [2, 5, "결제 연결", "hasPayment"],
    [2, 6, "배송 요청", "hasDelivery"],
  ].map(([a, b, name, id]) => ({ a, b, name, id })),
};
const base = "https://example.org/ontology#",
  rd = "http://www.w3.org/2000/01/rdf-schema#",
  owl = "http://www.w3.org/2002/07/owl#";
const iri = (id) => "<" + (id.includes(":") ? id : base + id) + ">",
  lit = JSON.stringify;
function ttl({ nodes, edges }) {
  return (
    "@prefix owl: <" +
    owl +
    "> .\n@prefix rdfs: <" +
    rd +
    "> .\n" +
    nodes
      .map(
        (n) =>
          iri(n.id) +
          " a owl:Class ; rdfs:label " +
          lit(n.name) +
          "@ko ; rdfs:comment " +
          lit(n.desc) +
          "@ko .",
      )
      .join("\n") +
    "\n" +
    edges
      .map((e) =>
        e.id === "subClassOf"
          ? iri(nodes[e.a].id) + " rdfs:subClassOf " + iri(nodes[e.b].id) + " ."
          : iri(e.id) +
            " a owl:ObjectProperty ; rdfs:label " +
            lit(e.name) +
            "@ko ; rdfs:domain " +
            iri(nodes[e.a].id) +
            " ; rdfs:range " +
            iri(nodes[e.b].id) +
            " .",
      )
      .join("\n")
  );
}
function parse(text, title) {
  let q = new Parser().parse(text),
    get = (id, p) =>
      q.find((t) => t.subject.value === id && t.predicate.value === rd + p)
        ?.object.value,
    types = (t) =>
      q
        .filter(
          (v) =>
            v.predicate.value.endsWith("#type") &&
            v.object.value === owl + t &&
            v.subject.termType === "NamedNode",
        )
        .map((v) => v.subject.value);
  let ids = [...new Set(types("Class"))],
    nodes = ids.map((id, i) => ({
      id,
      name: get(id, "label") || id.split(/[#/]/).pop(),
      desc: get(id, "comment") || "",
      source: title,
      i: 7,
      x: 110 + (i % 3) * 250,
      y: 90 + Math.floor(i / 3) * 200,
    })),
    edges = [];
  function add(a, b, name, id) {
    if (ids.includes(a) && ids.includes(b) && a !== b)
      edges.push({ a: ids.indexOf(a), b: ids.indexOf(b), name, id });
  }
  types("ObjectProperty").forEach((id) =>
    add(
      get(id, "domain"),
      get(id, "range"),
      get(id, "label") || id.split(/[#/]/).pop(),
      id,
    ),
  );
  q.filter((t) => t.predicate.value === rd + "subClassOf").forEach((t) =>
    add(t.subject.value, t.object.value, "상속", "subClassOf"),
  );
  if (!nodes.length) throw Error();
  return { title, nodes, edges };
}
function mark(n) {
  let I = symbols[n.i] || Box;
  return (
    <i style={{ color: colors[n.i], background: colors[n.i] + "16" }}>
      <I size={20} />
    </i>
  );
}
function App() {
  const [m, set] = state(() => {
      try {
        return JSON.parse(localStorage.getItem("onto") || "null") || sample;
      } catch {
        return sample;
      }
    }),
    { nodes: N, edges: E } = m,
    [s, select] = state(
      Math.max(
        0,
        N.findIndex((n) => n.id === "Order"),
      ),
    ),
    [modal, show] = state(""),
    [query, filter] = state(""),
    [tab, change] = state(0),
    [list, toggle] = state(false),
    [hand, move] = state(false),
    [left, tree] = state(false),
    [right, inspect] = state(false),
    [view, pan] = state({ x: 0, y: 0, z: 1 }),
    [history, H] = state([[], []]),
    [saved, save] = state(true);
  const canvas = useRef(),
    drag = useRef(),
    file = useRef(),
    n = N[s],
    pending = N.filter((n) => !n.approved);
  function fit() {
    let { clientWidth: w, clientHeight: h } = canvas.current,
      x = Math.min(...N.map((n) => n.x)) - 105,
      y = Math.min(...N.map((n) => n.y)) - 80,
      W = Math.max(...N.map((n) => n.x)) + 105 - x,
      B = Math.max(...N.map((n) => n.y)) + 80 - y,
      z = Math.min(w / W, h / B, 1.2);
    pan({ x: (w - W * z) / 2 - x * z, y: (h - B * z) / 2 - y * z, z });
  }
  useEffect(() => {
    let r = new ResizeObserver(fit);
    r.observe(canvas.current);
    return () => r.disconnect();
  }, [N.length, m.title]);
  useEffect(() => {
    try {
      localStorage.setItem("onto", JSON.stringify(m));
      save(true);
    } catch {
      save(false);
    }
  }, [m]);
  function commit(v, prev = m) {
    H(([a]) => [[...a.slice(-49), prev], []]);
    set(v);
  }
  function undo(i) {
    let h = history.map((a) => a.slice()),
      v = h[i].pop();
    h[1 - i].push(m);
    H(h);
    set(v);
    select(Math.min(s, v.nodes.length - 1));
  }
  function update(obj, k = s) {
    commit({ ...m, nodes: N.map((v, j) => (j === k ? { ...v, ...obj } : v)) });
  }
  function pick(i) {
    select(i);
    tree(false);
    inspect(true);
  }
  function zoom(f) {
    let { x, y, z } = view,
      w = canvas.current.clientWidth / 2,
      h = canvas.current.clientHeight / 2,
      r = Math.max(0.12, Math.min(3, z * f)) / z;
    pan({ x: w + (x - w) * r, y: h + (y - h) * r, z: z * r });
  }
  function download(json) {
    let a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([json ? JSON.stringify(m, null, 2) : ttl(m)]),
    );
    a.download = m.title + (json ? ".json" : ".ttl");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    show("");
  }
  async function load(f) {
    if (!f) return;
    try {
      let str = await f.text(),
        v = f.name.endsWith(".json") ? JSON.parse(str) : parse(str, f.name);
      if (
        !v.nodes?.length ||
        typeof v.title !== "string" ||
        !v.nodes.every(
          (n) =>
            typeof n.name === "string" &&
            typeof n.id === "string" &&
            Number.isFinite(n.x) &&
            Number.isFinite(n.y) &&
            typeof n.desc === "string" &&
            typeof n.source === "string" &&
            Number.isInteger(n.i),
        ) ||
        !v.edges.every(
          (e) =>
            v.nodes[e.a] &&
            v.nodes[e.b] &&
            typeof e.name === "string" &&
            typeof e.id === "string",
        )
      )
        throw Error();
      if (confirm(v.nodes.length + "개 클래스로 현재 작업을 교체할까요?")) {
        commit(v);
        select(0);
        filter("");
        show("");
        requestAnimationFrame(() => requestAnimationFrame(fit));
      }
    } catch {
      alert(
        "읽을 수 없는 파일입니다. OWL 클래스 선언이 있는 Turtle 또는 프로젝트 JSON을 선택하세요.",
      );
    }
  }
  function remove() {
    if (!confirm(n.name + " 클래스와 연결된 관계를 삭제할까요?")) return;
    commit({
      ...m,
      nodes: N.filter((_, i) => i !== s),
      edges: E.filter((e) => e.a !== s && e.b !== s).map((e) => ({
        ...e,
        a: e.a - (e.a > s),
        b: e.b - (e.b > s),
      })),
    });
    select(0);
  }
  const rel = (e, i) => (
    <div className="rel" key={i}>
      <button
        onClick={() => {
          pick(e.a === s ? e.b : e.a);
          show("");
        }}
      >
        {N[e.a].name} <ArrowRight /> {N[e.b].name}
        <small>{e.name}</small>
      </button>
      <button
        title="관계 삭제"
        onClick={() => commit({ ...m, edges: E.filter((x) => x !== e) })}
      >
        <X />
      </button>
    </div>
  );
  const edge = modal === "관계 추가";
  function submit(ev) {
    ev.preventDefault();
    let d = Object.fromEntries(new FormData(ev.target)),
      { id, name } = d;
    if (
      !name.trim() ||
      !(
        /^[A-Za-z_][\w-]*$/.test(id) ||
        /^https?:\/\/[^\s<>"{}|^\x60\\]+$/.test(id)
      )
    )
      return alert("이름과 유효한 영문 ID 또는 HTTP IRI를 입력하세요.");
    if (
      !(edge && id === "subClassOf") &&
      [...N, ...E].some(
        (v, i) =>
          !(modal === "클래스 편집" && i === s) && iri(v.id) === iri(id),
      )
    )
      return alert("이미 사용한 ID입니다.");
    if (edge) {
      let a = +d.a,
        b = +d.b;
      if (a === b || E.some((e) => e.a === a && e.b === b && e.id === id))
        return alert("다른 대상 또는 관계를 선택하세요.");
      commit({ ...m, edges: [...E, { a, b, id, name }] });
    } else if (modal === "클래스 편집") update({ ...d, approved: false });
    else {
      commit({
        ...m,
        nodes: [
          ...N,
          {
            ...d,
            i: 7,
            x: 360,
            y: Math.max(...N.map((n) => n.y)) + 170,
            source: "직접 입력",
          },
        ],
      });
      pick(N.length);
      filter("");
    }
    show("");
  }
  let edit = modal === "클래스 편집" ? n : null;
  return (
    <>
      <header>
        <strong>
          <Boxes size={29} />
          Ontology Studio
        </strong>
        <span className="project">{m.title}</span>
        {m.title === sample.title && <small>예시</small>}
        <div className="space" />
        <span className="save">
          <CloudCheck />
          {saved ? "자동 저장됨" : "저장 실패"}
        </span>
        <button title="불러오기" onClick={() => show("불러오기")}>
          <Upload />
          <b>불러오기</b>
        </button>
        <button
          className="primary"
          title="내보내기"
          onClick={() => show("내보내기")}
        >
          <Download />
          <b>내보내기</b>
        </button>
      </header>
      <main>
        <aside className={left ? "open" : ""}>
          <h3>
            탐색기
            <button title="클래스 추가" onClick={() => show("클래스 추가")}>
              <Plus />
            </button>
          </h3>
          <label className="search">
            <Search />
            <input
              placeholder="이름 또는 ID 검색"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          <div className="tabs">
            {["클래스", "관계"].map((t, i) => (
              <button
                key={i}
                className={tab === i ? "active" : ""}
                onClick={() => change(i)}
              >
                {t} {(i ? E : N).length}
              </button>
            ))}
          </div>
          <div className="scroll">
            {!tab && (
              <p>
                <ChevronDown />
                <Boxes /> owl:Thing
              </p>
            )}
            {(tab ? E : N).map(
              (v, i) =>
                (v.name + " " + v.id)
                  .toLowerCase()
                  .includes(query.toLowerCase()) &&
                (tab ? (
                  rel(v, i)
                ) : (
                  <button
                    key={i}
                    className={"row " + (i === s ? "selected" : "")}
                    style={{
                      paddingLeft: E.some(
                        (e) => e.id === "subClassOf" && e.a === i,
                      )
                        ? 52
                        : 27,
                    }}
                    onClick={() => {
                      pick(i);
                      if (!list) {
                        pan({
                          ...view,
                          x: canvas.current.clientWidth / 2 - v.x * view.z,
                          y: canvas.current.clientHeight / 2 - v.y * view.z,
                        });
                      }
                    }}
                  >
                    <Box color={colors[v.i]} />
                    {v.name}
                    {!v.approved && <em />}
                  </button>
                )),
            )}
          </div>
          <button
            className="review"
            onClick={() => {
              show("검토 대기");
              tree(false);
            }}
          >
            <ClipboardCheck />
            검토 대기 <small>{pending.length}</small>
          </button>
        </aside>
        <section>
          <nav>
            <button
              className="mobile"
              title="탐색기"
              onClick={() => {
                tree(!left);
                inspect(false);
              }}
            >
              <PanelLeft />
            </button>
            <button
              className={!list ? "active" : ""}
              onClick={() => toggle(false)}
            >
              <Network />
              그래프
            </button>
            <button
              className={list ? "active" : ""}
              onClick={() => toggle(true)}
            >
              <List />
              목록
            </button>
            <div className="space" />
            {[Undo2, Redo2].map((I, i) => (
              <button
                key={i}
                title={i ? "다시 실행" : "실행 취소"}
                disabled={!history[i].length}
                onClick={() => undo(i)}
              >
                <I />
              </button>
            ))}
            <button className="border" onClick={() => show("클래스 추가")}>
              <Plus />
              클래스
            </button>
            <button className="border" onClick={() => show("관계 추가")}>
              <Link2 />
              관계
            </button>
            <button
              className="mobile"
              title="상세 정보"
              onClick={() => {
                inspect(!right);
                tree(false);
              }}
            >
              <Settings2 />
            </button>
          </nav>
          <div
            className="canvas"
            ref={canvas}
            onWheel={(e) => !list && zoom(e.deltaY > 0 ? 0.9 : 1.1)}
            onPointerDown={(e) => {
              if (list || e.target.closest(".tools")) return;
              let k = e.target.closest("[data-k]")?.dataset.k;
              drag.current = {
                k: hand ? undefined : k,
                x: e.clientX,
                y: e.clientY,
                m,
                view,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              let d = drag.current;
              if (!d) return;
              let x = e.clientX - d.x,
                y = e.clientY - d.y;
              if (Math.abs(x) + Math.abs(y) < 4 && !d.moved) return;
              d.moved = true;
              if (d.k == null)
                pan({ ...view, x: d.view.x + x, y: d.view.y + y });
              else
                set({
                  ...m,
                  nodes: d.m.nodes.map((v, i) =>
                    i === +d.k
                      ? { ...v, x: v.x + x / view.z, y: v.y + y / view.z }
                      : v,
                  ),
                });
            }}
            onLostPointerCapture={() => {
              let d = drag.current;
              if (d?.k != null) {
                if (d.moved) commit(m, d.m);
                else pick(+d.k);
              }
              drag.current = null;
            }}
          >
            {list ? (
              <article>
                {N.map((v, i) => (
                  <button
                    key={i}
                    onClick={() => pick(i)}
                    className={i === s ? "selected" : ""}
                  >
                    {mark(v)}
                    {v.name}
                    <small>{v.id}</small>
                    <div className="space" />
                    {v.approved ? "승인됨" : "검토 대기"}
                  </button>
                ))}
              </article>
            ) : (
              <>
                <div
                  className="world"
                  style={{
                    transform:
                      "translate(" +
                      view.x +
                      "px," +
                      view.y +
                      "px) scale(" +
                      view.z +
                      ")",
                  }}
                >
                  <svg width="1" height="1" style={{ overflow: "visible" }}>
                    <defs>
                      <marker
                        id="arr"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0 0L6 3L0 6" fill="#8a9bb4" />
                      </marker>
                    </defs>
                    {E.map(({ a, b, name, id }, i) => {
                      let u = N[a],
                        v = N[b],
                        dx = v.x - u.x,
                        dy = v.y - u.y,
                        r =
                          1 / Math.max(Math.abs(dx) / 78, Math.abs(dy) / 37, 1),
                        w = name.length * 12 + 16;
                      return (
                        <g key={i}>
                          <path
                            d={
                              "M" +
                              u.x +
                              " " +
                              u.y +
                              " L" +
                              (v.x - dx * r) +
                              " " +
                              (v.y - dy * r)
                            }
                            stroke="#98a9c1"
                            strokeWidth="1.6"
                            strokeDasharray={id === "subClassOf" ? "6 4" : ""}
                            markerEnd="url(#arr)"
                          />
                          <g
                            transform={
                              "translate(" +
                              (u.x + dx / 2) +
                              " " +
                              (u.y + dy / 2) +
                              ")"
                            }
                          >
                            <rect
                              x={-w / 2}
                              y="-12"
                              width={w}
                              height="24"
                              rx="6"
                              fill="white"
                              stroke="#dce3ec"
                            />
                            <text
                              textAnchor="middle"
                              y="4"
                              fill="#566681"
                              fontSize="12"
                            >
                              {name}
                            </text>
                          </g>
                        </g>
                      );
                    })}
                  </svg>
                  {N.map((v, i) => (
                    <button
                      key={i}
                      data-k={i}
                      onKeyDown={(e) => e.key === "Enter" && pick(i)}
                      style={{ left: v.x, top: v.y }}
                      className={"node " + (s === i ? "chosen" : "")}
                    >
                      {mark(v)}
                      <div>
                        {v.name}
                        <small>{v.id.split(/[#/]/).pop()}</small>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="tools">
                  <button
                    title="선택"
                    className={!hand ? "active" : ""}
                    onClick={() => move(false)}
                  >
                    <MousePointer2 />
                  </button>
                  <button
                    title="이동"
                    className={hand ? "active" : ""}
                    onClick={() => move(true)}
                  >
                    <Hand />
                  </button>
                  <button title="축소" onClick={() => zoom(0.85)}>
                    <Minus />
                  </button>
                  {Math.round(view.z * 100)}%
                  <button title="확대" onClick={() => zoom(1.18)}>
                    <Plus />
                  </button>
                  <button title="화면에 맞춤" onClick={fit}>
                    <Maximize />
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
        <aside className={"detail " + (right ? "open" : "")}>
          <h3>
            상세 정보
            <button className="mobile" onClick={() => inspect(false)}>
              <X />
            </button>
          </h3>
          <div className="scroll">
            <h2>
              {mark(n)}
              {n.name}
            </h2>
            <p>
              <small>클래스</small>
              <small className={n.approved ? "green" : "gold"}>
                {n.approved ? "승인됨" : "검토 대기"}
              </small>
            </p>
            <h4>
              기본 정보<button onClick={() => show("클래스 편집")}>편집</button>
            </h4>
            <label>클래스 ID</label>
            {n.id}
            <label>설명</label>
            {n.desc || "설명 없음"}
            <label>출처</label>
            <p>
              <FileText />
              {n.source}
            </p>
            <h4>
              연결 관계
              <button title="관계 추가" onClick={() => show("관계 추가")}>
                <Plus />
              </button>
            </h4>
            {E.map((e, i) => (e.a === s || e.b === s) && rel(e, i))}
          </div>
          <footer>
            <button
              className="border"
              title="클래스 삭제"
              disabled={N.length === 1}
              onClick={remove}
            >
              <Trash2 />
            </button>
            <button
              className={n.approved ? "border" : "primary"}
              onClick={() => update({ approved: !n.approved })}
            >
              <Check />
              {n.approved ? "승인 취소" : "검토 승인"}
            </button>
          </footer>
        </aside>
      </main>
      {modal && (
        <div className="veil" onClick={() => show("")}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={submit}>
            <h3>
              {modal}
              <button type="button" onClick={() => show("")}>
                <X />
              </button>
            </h3>
            {modal === "검토 대기" ? (
              pending.length ? (
                pending.map((v) => (
                  <button
                    type="button"
                    key={v.id}
                    onClick={() => {
                      pick(N.indexOf(v));
                      show("");
                    }}
                  >
                    {mark(v)}
                    {v.name}
                    <ChevronRight />
                  </button>
                ))
              ) : (
                "검토가 완료되었습니다."
              )
            ) : modal === "불러오기" ? (
              <>
                프로젝트 JSON 또는 Turtle(.ttl)을 선택하세요. Turtle은 명시된
                OWL 클래스, 첫 라벨과 설명, 단순 상속과 객체 속성의 첫
                도메인·범위만 가져옵니다. 복잡한 제약이나 다른 정보가 누락되므로
                원본을 보관하세요.
                <input
                  type="file"
                  accept=".ttl,.json"
                  onChange={(e) => load(e.target.files[0])}
                />
              </>
            ) : modal === "내보내기" ? (
              <>
                미승인 항목을 포함한 전체 모델을 저장합니다. 새 ID의 기본 주소는{" "}
                {base} 입니다.
                <button
                  type="button"
                  className="primary"
                  onClick={() => download(false)}
                >
                  OWL 모델 다운로드 (.ttl)
                </button>
                <button
                  type="button"
                  className="border"
                  onClick={() => download(true)}
                >
                  배치와 검토 상태 포함 (.json)
                </button>
              </>
            ) : (
              <>
                {edge &&
                  ["a", "b"].map((k, i) => (
                    <label key={k}>
                      {i ? "대상" : "시작"} 클래스
                      <select
                        name={k}
                        defaultValue={i ? (s + 1) % N.length : s}
                      >
                        {N.map((v, j) => (
                          <option value={j} key={j}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                <label>
                  이름
                  <input name="name" required defaultValue={edit?.name} />
                </label>
                <label>
                  영문 ID 또는 IRI
                  <input name="id" required defaultValue={edit?.id} />
                </label>
                {edge ? (
                  "상속 관계는 ID에 subClassOf를 입력하세요."
                ) : (
                  <label>
                    설명
                    <textarea name="desc" defaultValue={edit?.desc} />
                  </label>
                )}
                <button className="primary">저장</button>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
