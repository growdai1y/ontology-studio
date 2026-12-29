import React, { useEffect, useState, useRef } from "react";
import { Store } from "n3";
import {
  FileCheck,
  Download,
  Play,
  FolderOpen,
  Trash2,
  Link2,
} from "lucide-react";

function useService(endpoint) {
  const [state, set] = useState({}),
    req = useRef();
  useEffect(() => () => req.current?.abort(), []);
  async function run(body) {
    const controller = (req.current = new AbortController());
    set({ busy: true });
    try {
      if (
        location.protocol !== "http:" ||
        !["127.0.0.1", "localhost"].includes(location.hostname)
      )
        throw Error("npm start로 실행한 로컬 서버에서 이용하세요.");
      const response = await fetch("/api/" + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(body),
        redirect: "error",
      });
      if (!response.headers.get("content-type")?.includes("application/json"))
        throw Error("v4 로컬 서버를 확인하세요.");
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (!controller.signal.aborted) set({ data });
    } catch (e) {
      if (!controller.signal.aborted) set({ error: e.message });
    }
  }
  return [
    state,
    run,
    () => {
      req.current?.abort();
      set({});
    },
  ];
}

export function Explain({ target = "", text, name }) {
  const [{ data, busy, error }, run, reset] = useService("explain");
  function render(line) {
    const terms = [...line.matchAll(/<([^>]+)>/g)].map((m) => name(m[1]));
    const [a, b] = terms;
    if (
      terms.length === 2 &&
      !line.includes("Object") &&
      !line.includes("Data")
    ) {
      if (line.startsWith("DisjointClasses("))
        return a + " 및 " + b + "에 동시에 속할 수 없습니다.";
      if (line.startsWith("SubClassOf("))
        return a + " → " + b + " (상위 클래스)";
      if (line.startsWith("ClassAssertion("))
        return b + " → " + a + " (개체 유형)";
    }
    return line.replace(/<([^>]+)>/g, (_, uri) => name(uri));
  }
  return (
    <div className="explain">
      {busy ? (
        <button onClick={reset}>원인 분석 중 · 중단</button>
      ) : (
        <button
          className="outline"
          onClick={() => (data ? reset() : run({ target, text }))}
        >
          {data ? "원인 닫기" : "모순 원인 분석"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p>모순을 일으키는 최소 공리 집합 한 가지 · {data.axioms.length}개</p>
          {data.axioms.map((a) => (
            <details key={a}>
              <summary>{render(a)}</summary>
              <pre>{a}</pre>
            </details>
          ))}
        </>
      )}
    </div>
  );
}

export function Validation({ text, go, name, shapes, editShapes }) {
  const [{ data, busy, error }, run, reset] = useService("validate");
  function edit(t) {
    reset();
    editShapes(t);
  }
  function download(value, file) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([value], { type: "text/turtle" }));
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const [warning, W] = useState("");
  return (
    <div className="workspace">
      <div className="panel">
        <div className="bar">
          <h2>
            <FileCheck />
            SHACL 검증
          </h2>
          <div className="grow" />
          <button disabled={busy} onClick={() => edit(SHAPES)}>
            주문 예제
          </button>
          <label className="file">
            <FolderOpen />
            규칙 열기
            <input
              hidden
              type="file"
              accept=".ttl,.nt"
              disabled={busy}
              onChange={async (e) => {
                const f = e.target.files[0];
                e.target.value = "";
                if (f) edit(await f.text());
              }}
            />
          </label>
          <button
            disabled={busy}
            onClick={() => download(shapes, "shapes.ttl")}
          >
            <Download />
            규칙 저장
          </button>
        </div>
        <p>
          현재 모델에 명시된 데이터만 검사합니다. 주문 예제는 기본 커머스
          모델용입니다.
        </p>
        <textarea
          style={{ height: 255 }}
          aria-label="SHACL 규칙"
          value={shapes}
          disabled={busy}
          spellCheck={false}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="bar">
          <small>Apache Jena · SHACL Core · Turtle</small>
          <div className="grow" />
          {busy ? (
            <button onClick={reset}>검증 중 · 중단</button>
          ) : (
            <button className="primary" onClick={() => run({ text, shapes })}>
              <Play />
              검증 실행
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      {data && (
        <div className="panel">
          <div className="bar">
            <h2 className={data.conforms ? "success" : "alert"}>
              {data.conforms
                ? "위반 없음"
                : "검증 결과 " + data.rows.length + "건"}
            </h2>
            <div className="grow" />
            <button
              className="outline"
              onClick={() => download(data.report, "validation.ttl")}
            >
              <Download />
              보고서 저장
            </button>
          </div>
          {data.conforms ? (
            <p>
              대상 개체가 없는 경우도 위반 없이 끝납니다. 규칙의 대상 IRI를
              확인하세요.
            </p>
          ) : (
            <div className="grid">
              <table>
                <thead>
                  <tr>
                    {["대상", "속성", "수준", "제약", "메시지"].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.slice(0, 1000).map(([a, p, l, c, m], i) => (
                    <tr key={i}>
                      <td>
                        <button
                          title={a}
                          onClick={() => {
                            if (!go(a))
                              W("편집기에 선언된 항목이 아닙니다. " + a);
                          }}
                        >
                          {name(a)}
                        </button>
                      </td>
                      <td title={p}>{name(p)}</td>
                      <td>{l.split("#").pop()}</td>
                      <td>
                        {c.split("#").pop().replace("ConstraintComponent", "")}
                      </td>
                      <td>{m}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.rows.length > 1000 && (
                <small>처음 1,000건만 표시합니다.</small>
              )}
              <p>{warning}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const owl = "http://www.w3.org/2002/07/owl#",
  type = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
function describe(q, file) {
  const ids = q
    .filter(
      (v) =>
        v.predicate.value === type &&
        v.object.value === owl + "Ontology" &&
        v.subject.termType === "NamedNode",
    )
    .map((v) => v.subject.value);
  const versions = q
    .filter(
      (v) =>
        v.predicate.value === owl + "versionIRI" &&
        ids.includes(v.subject.value),
    )
    .map((v) => v.object.value);
  return {
    q,
    file,
    ids,
    aliases: [...ids, ...versions],
    refs: [
      ...new Set(
        q
          .filter((v) => v.predicate.value === owl + "imports")
          .map((v) => v.object.value),
      ),
    ],
  };
}
export function Imports({ q, readFile, merge }) {
  const [docs, D] = useState([]),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  const root = describe(q, "현재 모델");
  const index = new Map(
    [root, ...docs].flatMap((d) => d.aliases.map((a) => [a, d])),
  );
  const used = new Set([root]),
    missing = new Set();
  for (const d of used)
    for (const uri of d.refs) {
      if (index.has(uri)) used.add(index.get(uri));
      else missing.add(uri);
    }
  async function add(files) {
    B(true);
    E("");
    try {
      const next = [...docs];
      for (const f of files) {
        const d = describe(await readFile(f), f.name);
        if (d.ids.length !== 1)
          throw Error(
            f.name + " · 명명된 owl:Ontology 선언이 하나 필요합니다.",
          );
        if (d.aliases.some((a) => index.has(a)))
          throw Error(f.name + " · 이미 등록된 온톨로지 IRI입니다.");
        d.aliases.forEach((a) => index.set(a, d));
        next.push(d);
      }
      D(next);
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  function apply() {
    if (
      !confirm(
        "참조된 파일의 공리를 현재 모델에 병합하고 owl:imports 선언을 제거합니다. 계속할까요?",
      )
    )
      return;
    const graph = new Store();
    for (const d of used)
      for (const t of d.q) {
        if (t.predicate.value === owl + "imports") continue;
        if (
          d !== root &&
          d.ids.includes(t.subject.value) &&
          (t.predicate.value === owl + "versionIRI" ||
            (t.predicate.value === type && t.object.value === owl + "Ontology"))
        )
          continue;
        graph.addQuad(t);
      }
    merge(graph.getQuads(null, null, null, null));
  }
  return (
    <div className="workspace">
      <div className="panel">
        <div className="bar">
          <h2>
            <Link2 />
            외부 온톨로지 가져오기
          </h2>
          <div className="grow" />
          <label className="file">
            <FolderOpen />
            참조 파일 선택
            <input
              type="file"
              multiple
              hidden
              disabled={busy}
              accept=".ttl,.nt,.owl,.rdf,.xml"
              onChange={(e) => {
                add([...e.target.files]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <p>
          현재 모델의 owl:imports와 선택한 파일의 온톨로지 IRI 또는 버전 IRI를
          대조합니다. 중첩 참조는 한 번씩만 병합합니다.
        </p>
        {!root.refs.length && (
          <p className="warning">
            현재 모델에 참조 선언이 없습니다. 상단 열기에서 examples/root.ttl을
            먼저 열어 보세요.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {[root, ...docs].map((d) => (
          <div className="doc" key={d === root ? "root" : d.ids[0]}>
            <div className="bar">
              <b>{d.file}</b>
              <small>
                {d.q.length}개 문장 · {used.has(d) ? "포함" : "참조되지 않음"}
              </small>
              <div className="grow" />
              {d !== root && (
                <button
                  disabled={busy}
                  onClick={() => D(docs.filter((v) => v !== d))}
                >
                  <Trash2 />
                  제거
                </button>
              )}
            </div>
            <small>{d.ids.join(" · ")}</small>
            {d.refs.map((a) => (
              <p key={a} className={index.has(a) ? "success" : "alert"}>
                {index.has(a) ? "연결됨" : "파일 필요"} · {a}
              </p>
            ))}
          </div>
        ))}
        <div className="bar">
          <p>
            미해결 참조 {missing.size}개 · 병합 대상 {used.size - 1}개
          </p>
          <div className="grow" />
          <button
            className="primary"
            disabled={busy || missing.size > 0 || used.size < 2}
            onClick={apply}
          >
            현재 모델에 병합
          </button>
        </div>
        <small>
          원본 파일은 수정되지 않습니다. 병합한 모델에서는 참조 선언과 가져온
          파일의 온톨로지·버전 선언이 제거됩니다. 실행 취소로 복원할 수
          있습니다.
        </small>
      </div>
    </div>
  );
}
