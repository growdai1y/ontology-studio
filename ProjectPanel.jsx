import React, { useState, useEffect } from "react";
import { Info, Database, RotateCcw, ShieldCheck, Download } from "lucide-react";
import { api } from "./ProjectKG.jsx";
import DataImport from "./DataImport.jsx";
import { LocalValidation } from "./local-validation/panel.jsx";

export async function syncProject(facts, stats) {
  if (!stats) return;
  const body = { facts, revision: stats.revision };
  let response = await api("sync", body);
  if (response.pending) {
    if (
      !confirm(
        "프로젝트 데이터에 미치는 영향\n" +
          response.impact.join("\n") +
          "\n변경 전 복구본을 남기고 온톨로지를 반영할까요?",
      )
    )
      throw Error("변경을 취소했습니다.");
    response = await api("sync", { ...body, confirm: true });
  }
  return response.revision;
}

export function GraphSource({ tab, pick, kg, indexed }) {
  if (!kg || !indexed || !["kg", "project"].includes(tab)) return null;
  return (
    <div className="mapTabs graphSource">
      <button aria-pressed={tab === "kg"} onClick={() => pick("kg")}>
        문서에서 찾은 개체
      </button>
      <button aria-pressed={tab === "project"} onClick={() => pick("project")}>
        가져온 데이터
      </button>
    </div>
  );
}
const fmt = (n) => n?.toLocaleString("ko-KR");
const graphNames = {
  data: "개체와 관계",
  ontology: "온톨로지",
  inferred: "추론한 상위 개념",
  shapes: "최근 검증 규칙",
};
const initialAsk =
  "ASK { ?s a <http://www.w3.org/2002/07/owl#NamedIndividual> }";
const initialShapes = `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
[] a sh:NodeShape ; sh:targetClass owl:NamedIndividual ;
   sh:property [ sh:path rdfs:label ; sh:minCount 1 ] .`;
function term(t) {
  if (!t) return "—";
  if (t.type === "uri") {
    const name = t.value.split(/[#/]/).pop();
    const known = {
      type: "유형",
      label: "이름",
      NamedIndividual: "개체",
      Class: "개념",
      ObjectProperty: "관계",
      DatatypeProperty: "속성",
      subClassOf: "상위 개념",
      domain: "시작 개념",
      range: "대상 유형",
    };
    if (Object.hasOwn(known, name)) return known[name];
    try {
      return decodeURIComponent(
        name.replace(
          /^(Individual|Class|ObjectProperty|DatatypeProperty)_/,
          "",
        ),
      );
    } catch {
      return name;
    }
  }
  return (
    t.value +
    (t["xml:lang"]
      ? " @" + t["xml:lang"]
      : t.datatype
        ? " · " + t.datatype.split("#").pop()
        : "")
  );
}
export default function ProjectPanel({
  tab,
  facts,
  ttl,
  indexed,
  pick,
  onBusy,
  onImported,
  issue,
}) {
  const [stats, update] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(""),
    [page, load] = useState(null),
    [graph, choose] = useState("data"),
    [report, show] = useState(null),
    [ask, setAsk] = useState(initialAsk),
    [shapes, setShapes] = useState(initialShapes),
    [detail, setDetail] = useState(false);
  useEffect(() => {
    let live = true;
    if (indexed)
      api("stats")
        .then((s) => {
          if (live) update(s);
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
    return () => {
      live = false;
    };
  }, [indexed]);
  async function run(label, fn) {
    if (busy) return;
    wait(label);
    onBusy(true);
    fail("");
    show(null);
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    } finally {
      wait("");
      onBusy(false);
    }
  }
  function check(release) {
    return run("온톨로지와 전체 데이터를 검사하고 있습니다…", async () => {
      if (issue) throw Error(issue);
      const revision = await syncProject(facts, stats);
      if (revision !== stats.revision) update(await api("stats"));
      show(await api("check", { revision, shapes, ask, release }));
    });
  }
  function view(offset) {
    return run("로컬 Fuseki에서 조회하고 있습니다…", async () => {
      const data = await api("view", {
        graph,
        offset,
        revision: stats.revision,
      });
      load({ ...data, offset });
    });
  }
  const status = (
    <>
      {busy && <span role="status">{busy}</span>}
      {error && <span role="alert">{error}</span>}
    </>
  );
  if (indexed && !stats)
    return (
      <div className="mapGuide">
        {error || "저장한 프로젝트를 여는 중입니다…"}
      </div>
    );
  if (tab === "import")
    return (
      <>
        <div className="mapGuide">
          <Info />
          선택한 온톨로지에 파일의 열을 연결합니다.{" "}
          {stats && (
            <>
              현재 개체 {fmt(stats.nodes)}개 · 다시 가져오면 기존 데이터 전체를
              교체합니다.
            </>
          )}
          {stats?.backup && (
            <button
              className="outline"
              disabled={!!busy}
              onClick={() =>
                confirm(
                  "현재 상태를 백업하고 직전 복구본으로 돌아갈까요? 저장하지 않은 화면 변경은 사라집니다.",
                ) &&
                run("복구 중…", async () => {
                  await api("restore", { revision: stats.revision });
                  location.reload();
                })
              }
            >
              <RotateCcw /> 직전 상태 복원
            </button>
          )}
          {status}
        </div>
        {issue ? (
          <p role="alert">{issue}</p>
        ) : (
          <DataImport
            facts={facts.filter((f) => f.selected)}
            ttl={ttl}
            busy={!!busy}
            onImport={async (file) => {
              if (
                stats &&
                !confirm(
                  "기존 데이터와 편집 이력을 백업한 뒤 가져온 데이터로 전체 교체합니다. 계속할까요?",
                )
              )
                return;
              await run(
                "참조와 자료형을 확인하고 TDB2에 저장하고 있습니다…",
                async () => {
                  const { token } = await api("prepare", {
                    facts,
                    revision: stats?.revision,
                  });
                  await api("import", file, token);
                  onImported();
                  pick("project");
                },
              );
            }}
          />
        )}
      </>
    );
  if (!indexed)
    return (
      <>
        <div className="mapGuide">
          <Info />
          현재 모델만 검사합니다. 외부 데이터를 함께 검사하려면 먼저 가져오세요.
          <button className="outline" onClick={() => pick("import")}>
            데이터 가져오기
          </button>
        </div>
        <LocalValidation text={ttl} issue={issue} onBusy={onBusy} />
      </>
    );
  const checking = tab === "rules";
  return (
    <>
      <div className="mapGuide">
        <Info />
        {checking
          ? "선택한 온톨로지와 가져온 데이터 전체를 검사합니다. 변경된 온톨로지는 검사 전에 반영됩니다."
          : "검토 폴더에 저장된 프로젝트를 조회합니다. 편집 중인 온톨로지는 반영 후 표시됩니다."}
      </div>
      <div className="cafeLab projectLab">
        <div className="labTitle">
          <div>
            <h2>{checking ? "프로젝트 검증·추론" : "프로젝트 저장과 조회"}</h2>
            <p>
              {stats.origin.replace(/\.kg\.json$/, "")} · 개체{" "}
              {fmt(stats.nodes)}개 · 관계 {fmt(stats.edges)}개 · 속성값{" "}
              {fmt(stats.values)}개
            </p>
          </div>
        </div>
        {checking ? (
          <div className="labSection">
            <h3>전체 데이터 검사</h3>
            <ol>
              <li>온톨로지의 OWL 일관성과 만족할 수 없는 개념을 확인합니다.</li>
              <li>
                온톨로지와 개체 전체에 SHACL 규칙을 적용합니다. 기본 규칙은
                개체마다 이름이 있는지 검사합니다.
              </li>
              <li>
                로컬 Fuseki에서 ASK 질의로 예상한 데이터가 있는지 확인합니다.
              </li>
            </ol>
            <p>
              상위 개념에 속한다는 추론 결과는 별도 그래프에 보관합니다. 검사와
              내보내기에는 직접 입력한 사실만 포함합니다.
            </p>
            <details>
              <summary>고급 설정 · SHACL과 SPARQL</summary>
              <label>
                SHACL Core
                <textarea
                  disabled={!!busy}
                  value={shapes}
                  rows={6}
                  onChange={(e) => {
                    show(null);
                    setShapes(e.target.value);
                  }}
                />
              </label>
              <label>
                SPARQL ASK
                <textarea
                  disabled={!!busy}
                  value={ask}
                  rows={2}
                  onChange={(e) => {
                    show(null);
                    setAsk(e.target.value);
                  }}
                />
              </label>
            </details>
            <div className="labFiles">
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => check(false)}
              >
                <ShieldCheck />
                전체 검증
              </button>
              <button
                className="outline"
                disabled={!!busy}
                onClick={() => check(true)}
              >
                <Download />
                검증 후 로컬 파일 저장
              </button>
            </div>
            <p>
              검증을 통과한 파일만 검토 폴더의 releases에 저장합니다. 운영
              서버로 전송하지 않습니다.
            </p>
            {report && (
              <div className="checkSuccess" role="status">
                <b>검증 통과 · 트리플 {fmt(report.triples)}개</b>
                <p>{report.path || report.checkedAt}</p>
                {report.manifest && <code>SHA-256 {report.manifest}</code>}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="labSection">
              <h3>데이터 조회</h3>
              <div className="labFiles">
                <select
                  aria-label="조회 그래프"
                  disabled={!!busy}
                  value={graph}
                  onChange={(e) => {
                    choose(e.target.value);
                    load(null);
                    fail("");
                  }}
                >
                  {Object.entries(graphNames).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() => view(0)}
                >
                  <Database />
                  조회
                </button>
                {page && (
                  <>
                    <span>
                      {fmt(page.count)}개 중{" "}
                      {page.count ? fmt(page.offset + 1) : 0}–
                      {fmt(page.offset + page.rows.length)}
                    </span>
                    <button
                      className="outline"
                      disabled={!!busy || !page.offset}
                      onClick={() => view(page.offset - 100)}
                    >
                      이전
                    </button>
                    <button
                      className="outline"
                      disabled={
                        !!busy || page.offset + page.rows.length >= page.count
                      }
                      onClick={() => view(page.offset + 100)}
                    >
                      다음
                    </button>
                    <label>
                      <input
                        type="checkbox"
                        checked={detail}
                        onChange={(e) => setDetail(e.target.checked)}
                      />{" "}
                      전체 IRI
                    </label>
                  </>
                )}
              </div>
              {page && (
                <div className="projectRows">
                  <table>
                    <thead>
                      <tr>
                        <th>주어 · 대상</th>
                        <th>술어 · 관계</th>
                        <th>목적어 · 값</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.rows.map((r, i) => (
                        <tr key={i}>
                          {["s", "p", "o"].map((k) => (
                            <td key={k} title={r[k].value}>
                              {detail ? r[k].value : term(r[k])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="labSection">
              <h3>어떻게 저장되나요?</h3>
              <p>
                주문 한 건은 ‘주문 1 → 유형 → 주문’, ‘주문 1 → 결제금액 →
                4,500’처럼 여러 문장으로 나뉩니다. 한 문장이 트리플 하나입니다.
              </p>
              <p>
                프로젝트마다 검토 폴더의 tdb2에 한 데이터셋이 생깁니다. 개념
                정의와 실제 사례는 그래프로 나뉘며 같은 개념 주소로 연결됩니다.
                출처와 수정 이력도 이곳에 보관합니다.
              </p>
              <details>
                <summary>그래프 주소와 디스크 저장 방식</summary>
                {Object.entries(graphNames).map(([k, v]) => (
                  <p key={k}>
                    {v} · urn:studio:{k}
                  </p>
                ))}
                <p>원본 행·이력 · urn:studio:provenance</p>
                <p>
                  그래프마다 파일을 만들지 않습니다. TDB2가
                  그래프·주어·술어·목적어 조합을 색인합니다. project-kg.sqlite는
                  다시 만들 수 있는 검색용 파일입니다. 백업할 때는 Studio를 닫고
                  검토 폴더 전체를 복사하세요.
                </p>
              </details>
            </div>
          </>
        )}
        {status}
      </div>
    </>
  );
}
