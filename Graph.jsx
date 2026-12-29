import React, {
  useRef,
  useState,
  useMemo,
  useCallback,
  useLayoutEffect,
} from "react";
import { indexGraph, scopeGraph, overview } from "./graph-scope.mjs";
import dagre from "@dagrejs/dagre";
import {
  Plus,
  Minus,
  Scan,
  Search,
  Maximize2,
  Minimize2,
  Network,
  Coffee,
  UserRound,
  ReceiptText,
  Box,
  Store,
  CreditCard,
  ListOrdered,
  CakeSlice,
  Shapes,
} from "lucide-react";

const widthOf = (s) =>
  Array.from(s || "").reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 14 : 8), 0);
const short = (s, max) =>
  widthOf(s) > max
    ? s.slice(0, Math.max(2, Math.floor(max / 14) - 1)) + "…"
    : s;
const edgeTitle = (v) => (v.kind === "subclass" ? "종류" : v.name);
const colors = ["#157862", "#3666ad", "#946028", "#8050ab", "#a34c6d"];
function symbol(type) {
  return (
    new Map(
      Object.entries({
        회원: UserRound,
        주문: ReceiptText,
        결제: CreditCard,
        메뉴: Shapes,
        매장: Store,
        주문항목: ListOrdered,
        음료: Coffee,
        디저트: CakeSlice,
      }),
    ).get(type) || Box
  );
}
export function diagram(facts, kg, applied) {
  const nodes = [],
    edges = [],
    byName = new Map();
  const node = (id, label, type, ref) => {
    if (byName.has(id)) return byName.get(id);
    const v = { id, label, type, ref, items: [] };
    byName.set(id, v);
    nodes.push(v);
    return v;
  };
  if (kg) {
    kg.nodes.forEach((v, i) => node(v.id, v.label, v.type, "nodes:" + i));
    kg.edges.forEach((v, i) =>
      edges.push({
        ref: "edges:" + i,
        a: v.source,
        b: v.target,
        label: v.property,
      }),
    );
    kg.values.forEach((v, i) =>
      byName
        .get(v.source)
        ?.items.push({ ref: "values:" + i, label: v.property, value: v.value }),
    );
  } else {
    const use = (v) => !applied || v.selected;
    facts.forEach((v, i) => {
      if (use(v) && v.kind === "class") node(v.name, v.name, "", i);
    });
    facts.forEach((v, i) => {
      if (!use(v) || v.kind === "class") return;
      const a = node(v.subject, v.subject, "", i);
      if (v.kind === "data") a.items.push({ ref: i, label: v.name, value: "" });
      else {
        node(v.object, v.object, "", i);
        edges.push({
          ref: i,
          a: v.subject,
          b: v.object,
          label: edgeTitle(v),
          sub: v.kind === "subclass",
        });
      }
    });
  }
  return { nodes, edges, byName };
}
function layout(graph, dir, details) {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: dir,
    ranksep: dir === "LR" ? 46 : 38,
    nodesep: 26,
    edgesep: 22,
    marginx: 18,
    marginy: 18,
    ranker: "tight-tree",
  });
  const ids = new Map();
  graph.nodes.forEach((n, i) => {
    const id = "v" + i;
    ids.set(n.id, id);
    const items = details ? n.items : [];
    g.setNode(id, {
      ...n,
      items,
      width: Math.min(
        208,
        Math.max(
          116,
          80 + widthOf(n.label),
          80 + widthOf(n.type),
          ...items.map((it) => widthOf(it.label + it.value) + 34),
        ),
      ),
      height: (n.type ? 57 : 46) + items.length * 25,
    });
  });
  graph.edges.forEach((e, i) => {
    if (!ids.has(e.a) || !ids.has(e.b)) return;
    g.setEdge(
      ids.get(e.a),
      ids.get(e.b),
      {
        ...e,
        width: Math.min(156, 18 + widthOf(e.label)),
        height: 23,
        labelpos: "c",
      },
      "e" + i,
    );
  });
  dagre.layout(g);
  return {
    nodes: g.nodes().map((k) => g.node(k)),
    edges: g.edges().map((k) => g.edge(k)),
    width: g.graph().width,
    height: g.graph().height,
  };
}
function hotkey(action) {
  return (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      action();
    }
  };
}
const point = (p) => p.x + "," + p.y;
function path(points) {
  let d = "M" + point(points[0]);
  for (let i = 1; i + 1 < points.length; i++) {
    const v = points[i],
      mid = (p) => ({
        x: v.x + (p.x - v.x) * 0.42,
        y: v.y + (p.y - v.y) * 0.42,
      });
    d +=
      " L" +
      point(mid(points[i - 1])) +
      " Q" +
      point(v) +
      " " +
      point(mid(points[i + 1]));
  }
  return d + " L" + point(points.at(-1));
}
export function Graph({
  graph: source,
  remote,
  focus,
  choose,
  kg,
  practice,
  facts,
  applied,
}) {
  const index = useMemo(
    () => indexGraph(source, kg && practice),
    [source, kg, practice],
  );
  const { orders, branches, roots } = index;
  const nodeIndices = useMemo(
    () => new Map(source.nodes.map((n, i) => [n.id, i])),
    [source],
  );
  const firstRoot = orders[0]?.id ?? (roots.length > 8 ? roots[0] : null);
  function initial() {
    const initialItem = index.search.find((v) => v.ref === focus);
    if (initialItem && orders.length) {
      const related = orders.find((o) =>
        scopeGraph(source, index, o.id, false, new Map()).nodes.some(
          (n) => n.id === initialItem.anchor,
        ),
      );
      if (related) return related.id;
    }
    if (
      initialItem &&
      !scopeGraph(source, index, firstRoot, false, new Map()).nodes.some(
        (n) => n.id === initialItem.anchor,
      )
    )
      return initialItem.anchor;
    return firstRoot;
  }
  const [rootKey, setRoot] = useState(initial),
    [whole, seeAll] = useState(false),
    [overrides, override] = useState(new Map()),
    [priority, pin] = useState(null);
  const root = source.byName.has(rootKey) ? rootKey : firstRoot;
  const graph = useMemo(
    () =>
      scopeGraph(
        source,
        index,
        root,
        remote ? true : whole,
        overrides,
        priority,
      ),
    [source, index, root, !!remote, whole, overrides, priority],
  );
  const dense = graph.nodes.length > 32 || graph.edges.length > 56;
  const palette = useMemo(() => {
    const map = new Map();
    for (const n of source.nodes)
      if (!map.has(n.type)) map.set(n.type, map.size);
    return map;
  }, [source]);
  function resetScope(id, all = false) {
    setRoot(id);
    seeAll(all);
    override(new Map());
    pin(null);
    move(null);
    find("");
  }
  function changeRoot(id) {
    resetScope(id);
    if (!applied) choose(source.byName.get(id ?? roots[0]).ref);
  }
  function toggle(id, count) {
    if (remote) {
      move(null);
      return remote.toggle(id);
    }
    const next = new Map(overrides).set(
      id,
      count ?? (graph.open.has(id) ? 0 : whole ? Infinity : 12),
    );
    override(next);
    if (!applied && next.get(id) === 0) {
      const remaining = scopeGraph(source, index, root, whole, next, priority);
      if (
        !remaining.nodes.some(
          (n) => n.ref === focus || n.items.some((a) => a.ref === focus),
        ) &&
        !remaining.edges.some((e) => e.ref === focus)
      )
        choose(source.byName.get(id).ref);
    }
    move(null);
  }

  const host = useRef(),
    drag = useRef(null);
  const [size, setSize] = useState([740, 460]),
    [camera, move] = useState(null),
    [details, show] = useState(true),
    [search, find] = useState(""),
    [full, expand] = useState(false);
  useLayoutEffect(() => {
    const el = host.current;
    const resize = new ResizeObserver(() => {
      setSize([el.clientWidth, el.clientHeight]);
      move(null);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  const [w, h] = size;
  const fit = (box) => Math.min(w / box.width, h / box.height, 1.38);
  const positions = useMemo(() => {
    if (!graph.nodes.length) return null;
    if (dense) return overview(graph, details);
    const a = layout(graph, "LR", details),
      b = layout(graph, "TB", details);
    return fit(a) > fit(b) * 0.98 ? a : b;
  }, [graph, w, h, details]);
  const scale = positions ? fit(positions) : 1;
  const canvas = useRef(null);
  const fitted = useMemo(
    () => ({
      x: (w - (positions?.width || 0) * scale) / 2,
      y: (h - (positions?.height || 0) * scale) / 2,
      k: scale,
    }),
    [w, h, positions, scale],
  );
  const { x, y, k } = camera || fitted;
  const zoom = useCallback(
    (factor, cx = w / 2, cy = h / 2) => {
      move((previous) => {
        const current = previous || fitted;
        if (current.k <= 0) return previous;
        const z = Math.min(
          3.8,
          Math.max(Math.min(0.14, scale), current.k * factor),
        );
        if (z === current.k) return previous;
        const ratio = z / current.k;
        return {
          k: z,
          x: cx - (cx - current.x) * ratio,
          y: cy - (cy - current.y) * ratio,
        };
      });
    },
    [w, h, fitted, scale],
  );

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    function wheel(event) {
      if (!event.deltaY) return;
      event.preventDefault();
      if (drag.current && (event.buttons & 1)) return;
      const rect = el.getBoundingClientRect();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const pixels = Math.max(-160, Math.min(160, event.deltaY * unit));
      zoom(
        Math.exp(-pixels * 0.0015),
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    }
    // React delegates wheel events passively. Only the SVG should consume scrolling.
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);
  const match = (s) =>
    s.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const found = search.trim()
    ? index.search
        .filter((v) => match(v.label + " " + v.caption + " " + (v.value || "")))
        .sort((a, b) => Number(match(b.label)) - Number(match(a.label)))
    : [];
  function jump(v) {
    const visible = positions.nodes.find((n) => n.id === v.anchor);
    if (
      !visible ||
      dense ||
      (v.a != null && !graph.edges.some((e) => e.ref === v.ref))
    ) {
      resetScope(v.anchor);
      pin(v.ref);
    } else {
      const z = Math.max(1, k);
      move({ k: z, x: w / 2 - visible.x * z, y: h / 2 - visible.y * z });
    }
    if (v.value !== undefined) show(true);
    pick(v.ref);
    find("");
  }
  const activeNode = positions?.nodes.find(
    (v) => v.ref === focus || v.items.some((a) => a.ref === focus),
  );
  const activeEdge = positions?.edges.find((e) => e.ref === focus);
  const edgeActive = (e) =>
    activeEdge === e || (!!activeNode && [e.a, e.b].includes(activeNode.id));
  function pick(ref) {
    if (!drag.current?.moved) {
      choose(ref);
      if (full) expand(false);
    }
  }
  return (
    <div
      className={"mapStage" + (full ? " expanded" : "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") expand(false);
      }}
    >
      <div className="mapTools">
        {remote ? (
          remote.toolbar
        ) : (
          <div className="mapSearch">
            <Search />
            <input
              aria-label="그래프 검색"
              value={search}
              placeholder={kg ? "개체나 관계 찾기" : "개념이나 관계 찾기"}
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && found.length) jump(found[0]);
                if (e.key === "Escape") find("");
              }}
            />
            {search.trim() && (
              <div className="mapMatches">
                {found.length > 100 && (
                  <small>
                    총 {found.length}건 중 상위 100건 · 검색어를 더 입력하세요
                  </small>
                )}
                {found.length
                  ? found.slice(0, 100).map((v, i) => (
                      <button key={i} onClick={() => jump(v)}>
                        {v.label} {v.value || ""} · {v.caption}
                      </button>
                    ))
                  : "검색 결과가 없습니다"}
              </div>
            )}
          </div>
        )}
        <label>
          <input
            type="checkbox"
            checked={details}
            onChange={() => {
              show(!details);
              move(null);
            }}
          />
          {kg ? "값" : "속성"} 표시
        </label>
        <div className="grow" />
        <button title="축소" onClick={() => zoom(0.8)}>
          <Minus />
        </button>
        <button title="전체 맞춤" onClick={() => move(null)}>
          <Scan /> 맞춤
        </button>
        <button title="확대" onClick={() => zoom(1.25)}>
          <Plus />
        </button>
        <button
          title={full ? "원래 크기" : "그래프 크게 보기"}
          onClick={() => expand(!full)}
        >
          {full ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      {!remote && source.nodes.length > 0 && (
        <div className="scopeTools">
          <label>
            {orders.length && !whole && orders.some((n) => n.id === root)
              ? "주문별 보기"
              : "시작점"}
            <select
              aria-label="그래프 시작점"
              value={
                whole
                  ? "all"
                  : root == null
                    ? "auto"
                    : "v" + source.nodes.findIndex((n) => n.id === root)
              }
              onChange={(e) => {
                const v = e.target.value;
                changeRoot(
                  v === "auto" ? firstRoot : source.nodes[+v.slice(1)].id,
                );
              }}
            >
              {whole && (
                <option value="all" disabled>
                  전체 그래프
                </option>
              )}
              {!orders.length && (
                <option value="auto">자동 · 루트 {roots.length}개</option>
              )}
              {(orders.length
                ? [
                    ...orders,
                    ...source.nodes.filter((n) => !orders.includes(n)),
                  ]
                : source.nodes
              ).map((n) => {
                const order = orders.includes(n),
                  who = order
                    ? index.incoming
                        .get(n.id)
                        .map((v) => source.byName.get(v.from))
                        .find((v) => v.id.startsWith("guest"))
                    : null;
                return (
                  <option key={n.id} value={"v" + nodeIndices.get(n.id)}>
                    {n.label}
                    {who ? " · " + who.label : n.type ? " · " + n.type : ""}
                  </option>
                );
              })}
            </select>
          </label>
          <button
            aria-pressed={!whole && !overrides.size}
            onClick={() => changeRoot(root)}
          >
            2단계
          </button>
          <button
            aria-pressed={whole && !overrides.size}
            onClick={() => resetScope(root, true)}
          >
            전체 보기
          </button>
          {!!graph.more.length && (
            <button
              className="loadBranches"
              onClick={() => {
                const v = graph.more[0];
                toggle(v.id, v.limit + 12);
              }}
            >
              {source.byName.get(graph.more[0].id).label} 더 보기 +
              {Math.min(12, graph.more[0].left)}
            </button>
          )}
          <div className="grow" />
          <small>
            {graph.nodes.length} / {source.nodes.length} {kg ? "개체" : "개념"}
          </small>
        </div>
      )}
      <div className="mapViewport" ref={host}>
        {!positions ? (
          <div className="mapEmpty">
            <Network />
            <b>개별 데이터가 없습니다</b>
            <p>
              {practice
                ? "이번 초안의 용어와 가상 주문 데이터가 맞지 않습니다. 연습 파일을 다시 불러와 예시 답안을 열어 보세요."
                : "지금 문서에서는 개념과 규칙만 확인했습니다. 주문번호와 구매 내역처럼 개별 기록이 적힌 자료를 함께 분석해 보세요."}
            </p>
          </div>
        ) : (
          <svg
            className="networkCanvas"
            aria-label={kg ? "지식 그래프" : "온톨로지 그래프"}
            role="group"
            ref={canvas}
            aria-description="마우스 휠로 확대·축소하고 드래그로 이동합니다."
            onPointerDown={(e) => {
              drag.current = {
                x,
                y,
                sx: e.clientX,
                sy: e.clientY,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || !(e.buttons & 1)) return;
              const dx = e.clientX - d.sx,
                dy = e.clientY - d.sy;
              if (Math.abs(dx) + Math.abs(dy) > 4) {
                d.moved = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                move({ x: d.x + dx, y: d.y + dy, k });
              }
            }}
            onPointerUp={() => {
              setTimeout(() => (drag.current = null), 0);
            }}
            onDoubleClick={() => move(null)}
          >
            <defs>
              {["#72948e", "#8163b8", "#067862"].map((c, i) => (
                <marker
                  key={c}
                  id={"tip" + i}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerUnits="userSpaceOnUse"
                  markerWidth="10"
                  markerHeight="10"
                  orient="auto-start-reverse"
                >
                  <path fill={c} d="M0 0 L10 5 L0 10 Z" />
                </marker>
              ))}
            </defs>
            <g transform={`translate(${x},${y}) scale(${k})`}>
              {positions.edges.map((e) => {
                const active = edgeActive(e),
                  idx = active ? 2 : e.sub ? 1 : 0,
                  d = path(e.points);
                const title =
                  graph.byName.get(e.a).label +
                  " → " +
                  e.label +
                  " → " +
                  graph.byName.get(e.b).label;
                return (
                  <g
                    key={e.ref}
                    className={
                      "mapEdge" +
                      (active ? " near" : "") +
                      (e.ref === focus ? " current" : "")
                    }
                    role="button"
                    tabIndex={0}
                    aria-label={title}
                    onClick={() => pick(e.ref)}
                    onKeyDown={hotkey(() => pick(e.ref))}
                  >
                    <title>{title}</title>
                    <path
                      d={d}
                      fill="none"
                      className="edgeStroke"
                      stroke={["#72948e", "#8163b8", "#067862"][idx]}
                      strokeWidth={active ? 2.6 : 1.9}
                      strokeDasharray={e.sub ? "6 4" : undefined}
                      markerEnd={"url(#tip" + idx + ")"}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="14"
                    />
                    <g className={dense && !active ? "quietLabel" : ""}>
                      <rect
                        x={e.x - e.width / 2}
                        y={e.y - 11.5}
                        width={e.width}
                        height="23"
                        rx="7"
                        stroke={
                          active ? "#16846f" : e.sub ? "#c8b6e6" : "#c4d9d5"
                        }
                        fill={
                          e.ref === focus
                            ? "#087865"
                            : e.sub
                              ? "#f5f0ff"
                              : "white"
                        }
                      />
                      <text
                        x={e.x}
                        y={e.y + 4.5}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight="600"
                        fill={
                          e.ref === focus
                            ? "white"
                            : e.sub
                              ? "#705296"
                              : "#305754"
                        }
                      >
                        {short(e.label || "이름", e.width - 10)}
                      </text>
                    </g>
                  </g>
                );
              })}
              {positions.nodes.map((v, i) => {
                const active = activeNode === v,
                  linked =
                    activeEdge && [activeEdge.a, activeEdge.b].includes(v.id);
                const color =
                  colors[(kg ? palette.get(v.type) : i) % colors.length];
                const Icon = symbol(v.type || v.label);
                const hh = v.type ? 57 : 46;
                const children = remote
                    ? remote.has(v.id)
                    : branches.get(v.id).length,
                  opened = remote ? remote.open(v.id) : graph.open.has(v.id);
                const textRoom = v.width - (children ? 76 : 49);
                return (
                  <g
                    key={"n" + i}
                    transform={`translate(${v.x - v.width / 2},${v.y - v.height / 2})`}
                  >
                    <g
                      className={"mapNode" + (active ? " current" : "")}
                      tabIndex={0}
                      role="button"
                      aria-label={v.label + (v.type ? " · " + v.type : "")}
                      onClick={() => pick(v.ref)}
                      onKeyDown={hotkey(() => pick(v.ref))}
                    >
                      <title>
                        {v.label} {v.type}
                      </title>
                      <rect
                        className="nodeCard"
                        width={v.width}
                        height={v.height}
                        fill={active ? "#ebfff7" : "white"}
                        stroke={
                          active ? "#087766" : linked ? "#54aa99" : "#b6cfc9"
                        }
                        strokeWidth={active ? 2.6 : linked ? 2 : 1.3}
                        rx="11"
                      />
                      <rect
                        x="10"
                        y={hh / 2 - 14}
                        rx="8"
                        width="28"
                        height="28"
                        fill={color}
                        opacity=".12"
                      />
                      <Icon
                        x="15"
                        y={hh / 2 - 9}
                        width="18"
                        height="18"
                        color={color}
                      />
                      <text
                        x="46"
                        y={hh / 2 + (v.type ? -3 : 5)}
                        fontSize="15"
                        fontWeight="700"
                        fill="#193937"
                      >
                        {short(v.label || "이름", textRoom)}
                      </text>
                      {v.type && (
                        <text
                          x="46"
                          y={hh / 2 + 14}
                          fontSize="12"
                          fill="#50726a"
                        >
                          {short(v.type, textRoom)}
                        </text>
                      )}
                      {!applied && !kg && facts[v.ref]?.selected && (
                        <circle cx={v.width - 7} cy="7" r="4" fill="#087766" />
                      )}
                    </g>
                    {children > 0 && (
                      <g
                        className="branchButton"
                        role="button"
                        tabIndex={0}
                        aria-expanded={opened}
                        aria-label={
                          v.label +
                          (remote ? " 연결 " : " 하위 " + children + "개 ") +
                          (opened ? "접기" : "펼치기")
                        }
                        transform={`translate(${v.width - 17},${hh / 2})`}
                        onClick={() => {
                          if (!drag.current?.moved) toggle(v.id);
                        }}
                        onKeyDown={hotkey(() => toggle(v.id))}
                      >
                        <title>
                          {v.label} ·{" "}
                          {remote ? "연결 " : "하위 " + children + "개 "}
                          {opened ? "접기" : "펼치기"}
                        </title>
                        <circle
                          r="11"
                          fill={opened ? "#e2f1eb" : "#086f60"}
                          stroke={opened ? "#b3d6cb" : "#086f60"}
                        />
                        <path
                          d={opened ? "M-5 0H5" : "M-5 0H5 M0 -5V5"}
                          stroke={opened ? "#14665a" : "white"}
                          strokeWidth="1.9"
                          strokeLinecap="round"
                        />
                      </g>
                    )}
                    {v.items.map((a, j) => (
                      <g
                        className="mapAttr"
                        key={a.ref}
                        role="button"
                        tabIndex={0}
                        aria-label={v.label + " · " + a.label + " " + a.value}
                        onClick={() => pick(a.ref)}
                        onKeyDown={hotkey(() => pick(a.ref))}
                        transform={"translate(0," + (hh + 25 * j) + ")"}
                      >
                        <title>
                          {a.label} {a.value}
                        </title>
                        <rect
                          x="3"
                          width={v.width - 6}
                          height="23"
                          rx="6"
                          fill={focus === a.ref ? "#bcf2db" : "#f3f7f7"}
                        />
                        <text x="11" y="16" fontSize="12" fill="#41615a">
                          {short(
                            a.label +
                              (a.value
                                ? "  " +
                                  a.value.replace(
                                    /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):00$/,
                                    "$1 $2",
                                  )
                                : ""),
                            (v.width - 18) * 1.13,
                          )}
                        </text>
                      </g>
                    ))}
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
      <div className="mapLegend">
        {remote ? (
          <b>{remote.legend}</b>
        ) : kg ? (
          <b>{practice ? "연습용 가상 주문" : "문서에서 찾은 데이터"}</b>
        ) : (
          <>
            <span>→ 관계</span>
            <span className="lineage">┄▷ 상위 개념</span>
          </>
        )}
        <div className="grow" />
        {remote ? (
          remote.hint
        ) : (
          <>
            {dense ? "연결선에 마우스를 올려 관계 확인" : "＋ 펼치기　− 접기"} ·
            연결 {graph.edges.length}/{source.edges.length}
          </>
        )}
      </div>
    </div>
  );
}
