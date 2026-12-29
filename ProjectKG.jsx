import React, { useEffect, useRef, useState, useMemo } from "react";
import {
  Database,
  Search,
  Download,
  FolderOpen,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import { Graph, diagram } from "./Graph.jsx";

const num = (n) => n.toLocaleString("ko-KR");
async function api(route, body = {}) {
  const upload = body instanceof File;
  const response = await fetch("/api/index/" + route, {
    method: "POST",
    headers: upload
      ? { "X-KG-Name": encodeURIComponent(body.name) }
      : { "Content-Type": "application/json" },
    body: upload ? body : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "조회에 실패했습니다.");
  return result;
}
// Rebuild the reachable window only. Closing a branch frees its pages but
// preserves descendants that still have another path to the root.
function windowAt(root, pages) {
  const nodes = new Map([[root.id, root]]),
    edges = new Map(),
    values = new Map(),
    reachable = new Map();
  for (const id of nodes.keys()) {
    const page = pages.get(id);
    if (!page) continue;
    reachable.set(id, page);
    for (const n of page.nodes) nodes.set(n.id, n);
    for (const e of page.edges) edges.set(e.seq, e);
    for (const v of page.values) values.set(v.seq, v);
  }
  if (nodes.size > 64 || edges.size > 96)
    throw Error(
      "현재 화면이 가득 찼습니다. 가지를 접거나 선택한 개체에서 탐색을 시작하세요.",
    );
  return {
    root,
    pages: reachable,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    values: [...values.values()],
  };
}
function Inspector({ part, item, onSave, visit, origin, values }) {
  const field = { nodes: "label", edges: "target", values: "value" }[part];
  const [edit, set] = useState(item[field]);
  return (
    <aside className="proof">
      <div className="proofHeading">
        <b>{item.type || item.property}</b>
        <small>수정 {item.rev}회</small>
      </div>
      <p>
        {item.id || item.source}
        {part === "edges" && " → " + item.target}
      </p>
      {part === "nodes" && (
        <button className="outline" onClick={() => visit(item.id)}>
          여기서 탐색 <ArrowRight />
        </button>
      )}
      <form
        className="editFields"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ part, seq: item.seq, rev: item.rev, [field]: edit.trim() });
        }}
      >
        <label>
          {
            {
              label: "개체 이름",
              value: "속성값",
              target: "연결 대상 ID · 같은 유형만 가능",
            }[field]
          }
          <input value={edit} onChange={(e) => set(e.target.value)} />
        </label>
        <button
          className="primary"
          disabled={!edit.trim() || edit.trim() === item[field]}
        >
          변경 저장
        </button>
      </form>
      {part === "nodes" && values}
      <div className="quote">
        <small>출처 · {item.row}행</small>
        <p>{origin}</p>
      </div>
      <p className="projectNote">
        연결 당시의 모델을 기준으로 검사합니다. 프로젝트 KG의 수정 이력과
        내보내기는 초안과 별도로 관리됩니다.
      </p>
    </aside>
  );
}
export default function ProjectKG() {
  const [stats, setStats] = useState(),
    [data, view] = useState(),
    [summary, overview] = useState(false),
    [focus, choose] = useState("nodes:0");
  const [busy, wait] = useState("연결 확인 중"),
    [message, tell] = useState(""),
    [error, fail] = useState("");
  const [type, filter] = useState(""),
    [q, query] = useState(""),
    [results, list] = useState(),
    file = useRef(),
    lock = useRef(false);
  const [trail, path] = useState([{}]),
    [back, remember] = useState([]);
  async function run(label, fn) {
    if (lock.current) return;
    lock.current = true;
    wait(label);
    fail("");
    tell("");
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    } finally {
      lock.current = false;
      wait("");
    }
  }
  async function open(id, steps = [{}], history = []) {
    const page = await api("page", { id, ...steps.at(-1) });
    const pages = new Map([[id, page]]);
    const outgoing = new Set(
      page.edges.filter((e) => e.source === id).map((e) => e.target),
    );
    for (const n of page.nodes
      .filter((n) => n.id !== id && outgoing.has(n.id) && n.out)
      .slice(0, 4)) {
      pages.set(
        n.id,
        await api("page", { id: n.id, direction: "out", limit: 4 }),
      );
    }
    view(windowAt(page.nodes[0], pages));
    overview(false);
    list(null);
    filter("");
    query("");
    choose("nodes:0");
    path(steps);
    remember(history);
  }
  function visit(id) {
    run("개체 조회 중", () =>
      open(
        id,
        [{}],
        data.root.id === id ? back : [...back.slice(-31), data.root.id],
      ),
    );
  }
  function load(upload) {
    return run(
      upload ? "파일을 읽고 관계와 자료형을 검사하는 중…" : "그래프 여는 중",
      async () => {
        const stats = upload ? await api("import", upload) : await api("stats");
        setStats(stats);
        await open(stats.first);
      },
    );
  }
  useEffect(() => {
    run("연결 확인 중", async () => {
      const info = await (await fetch("/api/session")).json();
      if (info.indexed) {
        const s = await api("stats");
        setStats(s);
        await open(s.first);
      }
    });
  }, []);
  function toggle(id) {
    run("연결 조회 중", async () => {
      const pages = new Map(data.pages);
      if (pages.has(id)) pages.delete(id);
      else
        pages.set(
          id,
          await api("page", {
            id,
            ...(id === data.root.id ? trail.at(-1) : { limit: 6 }),
          }),
        );
      const next = windowAt(data.root, pages);
      view(next);
      choose("nodes:" + next.nodes.findIndex((n) => n.id === id));
      if (
        id !== data.root.id &&
        (pages.get(id)?.more || pages.get(id)?.valueMore)
      )
        tell(
          "일부 연결만 표시했습니다. ‘여기서 탐색’을 눌러 다음 페이지를 보세요.",
        );
    });
  }
  function search(cursors = [{}], category = type, text = q) {
    run("검색 중", async () =>
      list({
        ...(await api("search", {
          q: text,
          type: category,
          ...cursors.at(-1),
        })),
        cursors,
      }),
    );
  }
  const kg = useMemo(
    () =>
      summary
        ? {
            nodes: Object.entries(stats.types).map(([id, n]) => ({
              id,
              type: num(n) + "개",
              label: id,
            })),
            edges: stats.links.map((e) => ({
              ...e,
              property: e.property + " · " + num(e.count),
            })),
            values: [],
          }
        : data,
    [summary, stats, data],
  );
  const graph = useMemo(() => kg && diagram([], kg), [kg]);
  const status = (
    <>
      {" "}
      {busy && (
        <span role="status">
          <LoaderCircle className="turn" />
          {busy}
        </span>
      )}
      {message && <span role="status">{message}</span>}
      {error && <span role="alert">{error}</span>}
    </>
  );
  if (!data)
    return (
      <section className="projectKG">
        <div className="kgWelcome">
          <Database size={36} />
          <h2>프로젝트 데이터 연결</h2>
          <p>
            AI가 만든 온톨로지에 맞춰 개체·관계·속성값을 준비하세요.
            <br />
            파일을 한 번 연결하면 다음부터는 필요한 부분만 바로 열립니다.
          </p>
          <input
            ref={file}
            type="file"
            accept=".json,.gz"
            hidden
            onChange={(e) => {
              const f = e.target.files[0];
              e.target.value = "";
              if (f) load(f);
            }}
          />
          <button
            disabled={!!busy}
            className="primary"
            onClick={() => (stats ? load() : file.current.click())}
          >
            <FolderOpen />
            {stats ? "다시 열기" : "KG 파일 선택"}
          </button>
          <small>
            JSON 또는 JSON.gz · 검토 폴더당 1개 · 압축 해제 후 최대 8 GiB
          </small>
          {status}
          <details>
            <summary>파일 형식과 저장 방식</summary>
            <p>
              nodes, edges, values 배열을 모두 포함하세요. 유형과 속성은 폴더를
              열 때의 AI 원안 또는 지정한 저장 모델과 일치해야 합니다. 카페
              예시는 설치 ZIP의 examples/practice/cafe-kg.json에서 확인하세요.
            </p>
            <p>
              원본은 유지되며 이 패널의 서버에 별도 색인이 저장됩니다. 이후 초안
              변경과 연습용 검증·추론은 자동 적용되지 않습니다.
            </p>
          </details>
        </div>
      </section>
    );
  const [part, i] = focus.split(":"),
    item = kg[part][i],
    root = data.root,
    first = data.pages.get(root.id);
  const cursor = trail.at(-1);
  function next(field, seq) {
    run("조회 중", () =>
      open(root.id, [...trail, { ...cursor, [field]: seq }], back),
    );
  }
  const remote = {
    has: (id) =>
      !summary &&
      graph.byName.has(id) &&
      data.nodes.some((n) => n.id === id && (n.out || n.in)),
    open: (id) => data.pages.has(id),
    toggle,
    legend: summary
      ? "유형별 개체 수와 관계 수"
      : `현재 개체 ${kg.nodes.length}개 · 관계 ${kg.edges.length}개`,
    hint: summary ? "유형을 누르면 개체 목록이 열립니다" : "＋ 펼치기　− 접기",
    toolbar: summary ? (
      <b>전체 유형과 관계</b>
    ) : (
      <>
        {!!back.length && (
          <button
            onClick={() =>
              run("조회 중", () => open(back.at(-1), [{}], back.slice(0, -1)))
            }
          >
            뒤로
          </button>
        )}
        <b className="projectRoot" title={root.label}>
          시작점 · {root.label}
        </b>
        {trail.length > 1 && (
          <button
            onClick={() =>
              run("조회 중", () => open(root.id, trail.slice(0, -1), back))
            }
          >
            이전
          </button>
        )}
        {first?.more && (
          <button onClick={() => next("after", first.edges.at(-1).seq)}>
            다음 연결
          </button>
        )}
        {first?.valueMore && (
          <button onClick={() => next("valueAfter", first.values.at(-1).seq)}>
            다음 값
          </button>
        )}
      </>
    ),
  };
  return (
    <section className="projectKG" aria-busy={!!busy}>
      <div className="projectBar">
        <Database />
        <b>개체 {num(stats.nodes)}</b>· 관계 {num(stats.edges)} · 속성값{" "}
        {num(stats.values)}
        <div className="grow" />
        <button
          className="outline"
          onClick={() => {
            overview(!summary);
            list(null);
            choose("nodes:0");
          }}
        >
          {summary ? "개체로 돌아가기" : "전체 구조"}
        </button>
        <button
          className="outline"
          onClick={() =>
            run("전체 KG 저장 중", async () =>
              tell("검토 폴더에 저장했습니다 · " + (await api("export")).file),
            )
          }
        >
          <Download />
          전체 TTL 저장
        </button>
      </div>
      <form
        className="projectSearch"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <select
          aria-label="개체 유형"
          value={type}
          onChange={(e) => {
            filter(e.target.value);
            list(null);
          }}
        >
          <option value="">모든 유형</option>
          {Object.entries(stats.types).map(([t, n]) => (
            <option key={t} value={t}>
              {t} ({num(n)})
            </option>
          ))}
        </select>
        <input
          aria-label="전체 KG 검색"
          placeholder="이름 앞부분 또는 정확한 ID"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            list(null);
          }}
        />
        <button className="primary">
          <Search />
          검색
        </button>
        {status}
        {results && (
          <div className="projectMatches" key={results.cursors.length}>
            <div>
              <b>
                {results.items.length
                  ? "검색 결과"
                  : "일치하는 개체가 없습니다"}
              </b>
              <div className="grow" />
              {results.cursors.length > 1 && (
                <button
                  type="button"
                  onClick={() => search(results.cursors.slice(0, -1))}
                >
                  이전 결과
                </button>
              )}
              {results.more && (
                <button
                  type="button"
                  onClick={() =>
                    search([
                      ...results.cursors,
                      {
                        after: results.items.at(-1).label,
                        last: results.items.at(-1).id,
                      },
                    ])
                  }
                >
                  다음 결과
                </button>
              )}
              <button type="button" onClick={() => list(null)}>
                닫기
              </button>
            </div>
            {results.items.map((n) => (
              <button type="button" key={n.id} onClick={() => visit(n.id)}>
                <b>{n.label}</b>
                <span>
                  {n.type} · {n.id}
                </span>
              </button>
            ))}
          </div>
        )}
      </form>
      <div className={"graphSplit" + (summary ? " noData" : "")}>
        <Graph
          key={summary ? "summary" : root.id + ":" + trail.length}
          {...{ graph, kg: true, remote, focus }}
          choose={(ref) => {
            if (!summary) {
              list(null);
              return choose(ref);
            }
            const [part, i] = ref.split(":");
            if (part === "nodes") {
              const t = kg.nodes[i].id;
              filter(t);
              query("");
              search([{}], t, "");
            } else {
              const e = kg.edges[i];
              tell(e.source + " → " + e.target + " · " + e.property + "건");
            }
          }}
        />
        {!summary && (
          <Inspector
            key={part + ":" + item.seq + ":" + item.rev}
            {...{ item, part, visit, origin: stats.origin }}
            values={data.values
              .filter((a) => a.source === item.id)
              .map((a) => (
                <button
                  key={a.seq}
                  className="projectAttr"
                  onClick={() => choose("values:" + kg.values.indexOf(a))}
                >
                  {a.property} <b>{a.value}</b>
                </button>
              ))}
            onSave={(change) =>
              run("저장 중", async () => {
                await api("edit", change);
                await open(
                  part === "nodes" ? item.id : item.source,
                  [{}],
                  back,
                );
                tell("변경 내용을 저장했습니다.");
              })
            }
          />
        )}
      </div>
    </section>
  );
}
