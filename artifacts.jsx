import { LocalValidation } from "./local-validation/panel.jsx";
import { Database } from "lucide-react";
import ProjectKG, { api as projectApi } from "./ProjectKG.jsx";
import ProjectPanel, { GraphSource, syncProject } from "./ProjectPanel.jsx";
import { CafeLab } from "./CafeLab.jsx";
import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  ShieldCheck,
  Check,
  Network,
  Workflow,
  Table2,
  Undo2,
  Redo2,
  Save,
  Info,
} from "lucide-react";
import { generate, datatypes } from "./extract.mjs";
import { Parser } from "n3";
import { Graph, diagram } from "./Graph.jsx";
import { withKG } from "./kg.mjs";
const label = (v) => [v.subject, v.name, v.object].filter(Boolean).join(" → ");
const changed = (v, initial) =>
  ["subject", "name", "object", "description"].some((k) => v[k] !== initial[k]);
const kinds = {
  class: "개념",
  relation: "관계",
  subclass: "상위 개념",
  data: "속성",
};
const groups = { nodes: "개체", edges: "개체 간 관계", values: "속성값" };
const example = (s) => s === "reference" || s === "practice";
const kgTitle = (item, kg) =>
  [
    item.type,
    item.label,
    kg.nodes.find((n) => n.id === item.source)?.label,
    item.property,
    kg.nodes.find((n) => n.id === item.target)?.label,
    item.value,
  ]
    .filter(Boolean)
    .join(" · ");
const selectedFacts = (d) => d.facts.filter((v) => v.selected);
const fields = (facts, kind) => [
  ...new Set(facts.filter((v) => v.kind === kind).map((v) => v.name)),
];
function KGInspector({
  kg,
  original,
  focus,
  change,
  types,
  facts,
  sources,
  practice,
}) {
  const [part, i] = focus.split(":");
  const v = kg[part][i],
    old = original[part][i];
  const cite = practice
    ? {
        file: "가상주문.txt",
        location: v.row + "행",
        text: SAMPLE_ROWS[v.row - 1],
      }
    : sources?.[v.row];
  const options = kg.nodes.map((n) => [n.id, n.label + " · " + n.type]);
  const select = (k, title, items) => (
    <label>
      {title}
      <select
        value={v[k]}
        onChange={(e) => change(part, +i, k, e.target.value)}
      >
        {items.map((a) => {
          const [id, text] = Array.isArray(a) ? a : [a, a];
          return (
            <option key={id} value={id}>
              {text}
            </option>
          );
        })}
      </select>
    </label>
  );
  const input = (k, title) => (
    <label>
      {title}
      <input
        value={v[k]}
        onChange={(e) => change(part, +i, k, e.target.value)}
      />
    </label>
  );
  return (
    <div className="proof">
      <div className="proofHeading">
        <b>{groups[part]} 수정</b>
        <small>{practice ? "가상 주문" : "문서 근거"}</small>
      </div>
      <div className="editFields">
        {part === "nodes" ? (
          <>
            {input("label", "개체 이름")}
            {select("type", "해당 개념", types)}
          </>
        ) : (
          <>
            {select("source", "시작 개체", options)}
            {select(
              "property",
              part === "edges" ? "관계" : "속성",
              fields(facts, part === "edges" ? "relation" : "data"),
            )}
            {part === "edges"
              ? select("target", "대상 개체", options)
              : input("value", "값")}
          </>
        )}
      </div>
      {JSON.stringify(old) !== JSON.stringify(v) && (
        <div className="quote">수정 전 · {kgTitle(old, original)}</div>
      )}
      {cite && (
        <div className="quote">
          <small>
            {cite.file} · {cite.location}
          </small>
          <p>{cite.text}</p>
        </div>
      )}
    </div>
  );
}
export function MapTabs({
  tab,
  setTab,
  kg,
  count,
  lab,
  local,
  project,
  indexed,
  checking,
  table = true,
}) {
  return (
    <div className="mapTabs" inert={checking || undefined}>
      <button aria-pressed={tab === "schema"} onClick={() => setTab("schema")}>
        <Workflow />
        온톨로지 <small>개념 {count}</small>
      </button>
      <button
        aria-pressed={tab === "kg" || tab === "project"}
        onClick={() => setTab(project && indexed ? "project" : "kg")}
      >
        <Network />
        지식 그래프 (KG){" "}
        {!(project && indexed) && <small>개체 {kg?.nodes.length || 0}</small>}
      </button>
      {project && (
        <button
          aria-pressed={tab === "import"}
          onClick={() => setTab("import")}
        >
          <Database />
          데이터 가져오기
        </button>
      )}
      {lab && (
        <button aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>
          <ShieldCheck />
          검증·추론
        </button>
      )}
      {local && (
        <button
          aria-pressed={tab === "fuseki"}
          onClick={() => setTab("fuseki")}
        >
          <Database /> 로컬 Fuseki
        </button>
      )}
      {table && (
        <button aria-pressed={tab === "table"} onClick={() => setTab("table")}>
          <Table2 />
          검토표
        </button>
      )}
    </div>
  );
}
export function ModelGraph({
  indexed: existing,
  ttl,
  session,
  model,
  source,
  revise,
  focus,
  practiceSession,
}) {
  const project =
    window.javaEngine &&
    !practiceSession &&
    !example(source) &&
    !session.hosted &&
    !!session.facts;
  const [indexed, mark] = useState(existing),
    [checking, check] = useState(false);
  const [tab, pick] = useState(
    project && indexed
      ? "project"
      : typeof focus === "string" && model.kg
        ? "kg"
        : "schema",
  );
  const kg = tab === "kg";
  const graph = useMemo(
    () => diagram(kg ? [] : model.facts, kg ? model.kg : null, true),
    [model, kg],
  );
  return (
    <div className="studioGraph modelGraph">
      <MapTabs
        {...{
          tab,
          indexed,
          local: project,
          checking,
          project,
          kg: model.kg,
          setTab: pick,
          lab: project || (window.javaEngine && example(source) && model.kg),
          table: false,
          count: diagram(model.facts, null, true).nodes.length,
        }}
      />
      {project && <GraphSource {...{ tab, pick, kg: model.kg, indexed }} />}
      {project && ["import", "rules", "fuseki"].includes(tab) ? (
        <ProjectPanel
          key={tab}
          {...{
            tab,
            facts: model.facts,
            ttl,
            indexed,
            pick,
            onBusy: check,
            onImported: () => {
              session.indexed = true;
              mark(true);
            },
          }}
        />
      ) : project && tab === "project" ? (
        <ProjectKG />
      ) : (
        <>
          <div className="mapGuide">
            {tab === "rules"
              ? "저장 대상 KG에서 실행합니다. 추론 결과는 별도로 내려받을 수 있습니다."
              : model.file
                ? "검토 폴더에 저장됨 · " + model.file
                : "반영된 모델입니다."}{" "}
            {tab !== "rules" && "항목을 누르면 수정할 수 있습니다."}
          </div>
          {tab === "rules" ? (
            <CafeLab
              kg={model.kg}
              facts={model.facts.filter((v) => v.selected)}
              run={engine}
              visit={revise}
            />
          ) : kg && !model.kg ? (
            <div className="mapEmpty">
              <b>이 모델에는 개별 데이터가 포함되지 않았습니다.</b>
              <button className="outline" onClick={() => revise()}>
                초안 확인
              </button>
            </div>
          ) : (
            <Graph
              key={tab}
              {...{
                graph,
                choose: revise,
                kg,
                practice: example(source),
                applied: true,
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
async function engine(action, input, signal) {
  const response = await fetch("/api/" + action, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "저장할 수 없습니다.");
  return data;
}
export default function Artifacts({
  base,
  commit,
  draft,
  setDraft,
  session,
  focus,
  focusRow: F,
  model,
}) {
  const practice = example(session.source || draft.source);
  const project =
    window.javaEngine &&
    !practice &&
    !session.practiceSession &&
    !session.hosted;
  const [indexed, mark] = useState(session.indexed);
  const [tab, pick] = useState(
    project && session.indexed && !focus
      ? "project"
      : typeof focus === "string"
        ? "kg"
        : "schema",
  );
  const [trace, T] = useState(false),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(false),
    [error, fail] = useState(""),
    [history, remember] = useState([[], []]);
  const renameStart = useRef();
  useEffect(() => {
    if (!history[0].length) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [history]);
  const { facts, original, kg, originalKG, includeKG } = draft;
  const isKG = tab === "kg";
  const cur = facts[focus];
  const selected = selectedFacts(draft).length,
    all = selected === facts.length;
  const graph = useMemo(
    () => diagram(isKG ? [] : facts, isKG ? kg : null, false),
    [isKG, kg, facts],
  );
  const types = [
    ...new Set(
      facts.flatMap((v) =>
        v.kind === "class"
          ? [v.name]
          : v.kind === "data"
            ? [v.subject]
            : [v.subject, v.object],
      ),
    ),
  ];
  const sources = session.kgSources || draft.kgSources;
  function choose(i) {
    F(i);
    if (tab === "table")
      document
        .getElementById("candidate-" + i)
        ?.scrollIntoView({ block: "nearest" });
  }
  function setTab(t) {
    if (t === "kg" && typeof focus !== "string")
      F(kg?.nodes.length ? "nodes:0" : null);
    if (t !== "kg" && !cur) F(0);
    pick(t);
  }
  function revise(patch) {
    fail("");
    remember(([undo]) => [[...undo.slice(-39), draft], []]);
    setDraft({ ...draft, ...patch });
  }
  function undo(i) {
    const stacks = history.map((a) => a.slice());
    const prev = stacks[i].pop();
    stacks[1 - i].push(draft);
    setDraft(prev);
    remember(stacks);
    fail("");
    renameStart.current = null;
  }
  function change(i, attrs) {
    const before = (attrs.name !== undefined && renameStart.current) || draft;
    const previous = before.facts[i];
    const rename = attrs.name !== undefined;
    let next = kg;
    if (kg && rename) {
      const [part, key] =
        previous.kind === "class"
          ? ["nodes", "type"]
          : previous.kind === "relation"
            ? ["edges", "property"]
            : ["values", "property"];
      next = {
        ...kg,
        [part]: kg[part].map((v, j) =>
          before.kg[part][j][key] === previous.name
            ? { ...v, [key]: attrs.name }
            : v,
        ),
      };
    }
    revise({
      kg: next,
      facts: facts.map((v, j) => {
        if (i === j) return { ...v, selected: true, ...attrs };
        if (!rename || previous.kind !== "class" || v.kind === "class")
          return v;
        const orig = before.facts[j];
        return {
          ...v,
          subject: orig.subject === previous.name ? attrs.name : v.subject,
          object:
            v.kind !== "data" && orig.object === previous.name
              ? attrs.name
              : v.object,
        };
      }),
    });
  }
  function changeKG(part, i, k, value) {
    revise({
      kg: {
        ...kg,
        [part]: kg[part].map((v, j) => (i === j ? { ...v, [k]: value } : v)),
      },
      includeKG: true,
    });
  }
  function endpoint(field, title) {
    return (
      <label>
        {title}
        <select
          value={cur[field]}
          onChange={(e) => change(focus, { [field]: e.target.value })}
        >
          {types.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
    );
  }
  const [computed, update] = useState(null);
  // Practice previews are independent of the model export checkbox.
  const [previewKG, setPreviewKG] = useState(true);
  const withData = tab === "fuseki" && practice ? previewKG : includeKG;
  const request = useMemo(
    () => ({ facts, base, kg: withData ? kg : null }),
    [facts, base, kg, withData, trace],
  );
  async function evaluate(input, signal) {
    const names = input.facts
      .filter((v) => v.kind === "class" && v.selected)
      .map((v) => v.name.trim());
    if (new Set(names).size !== names.length)
      throw Error("같은 이름의 개념이 있습니다. 서로 다른 이름을 입력하세요.");
    if (window.javaEngine) {
      const data = await engine("merge", input, signal);
      return { ...data, q: new Parser().parse(data.ttl) };
    }
    const rows = input.facts.map((v, i) =>
      changed(v, original[i])
        ? {
            ...v,
            evidence: v.evidence.map((e) => ({
              ...e,
              origin:
                e.origin + " 제안 (" + label(original[i]) + ") · 사용자 수정",
            })),
          }
        : v,
    );
    const result = withKG(
      generate(rows, [], base, trace),
      input.kg,
      base,
      originalKG,
      sources,
    );
    if (result.errors.length) throw Error(result.errors.join(" · "));
    return result;
  }
  useEffect(() => {
    if (!selected) return;
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await evaluate(request, c.signal);
        if (!c.signal.aborted) update({ request, ...data });
      } catch (e) {
        if (!c.signal.aborted) update({ request, error: e.message });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [request]);
  const result = computed?.request === request ? computed : null;
  async function apply(save) {
    if (busy || !selected) return;
    const rows = facts;
    const input = { ...request, facts: rows };
    const action = save ? "검토 폴더에 새 파일로 저장" : "모델에 반영";
    if (
      !confirm(
        "온톨로지 " +
          selected +
          "/" +
          rows.length +
          "건" +
          (includeKG ? (practice ? "과 가상 주문 KG" : "과 KG") : "") +
          "을 " +
          action +
          "할까요?" +
          (trace ? " 원문이 포함됩니다." : ""),
      )
    )
      return;
    setBusy(true);
    fail("");
    try {
      const data = result?.q ? result : await evaluate(input);
      if (project && indexed)
        await syncProject(rows, await projectApi("stats"));
      const file = save ? (await engine("save", input)).file : null;
      commit(data.q, rows, file);
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="studioGraph reviewScreen" inert={busy ? true : undefined}>
      <div className="mapMenu" inert={checking || undefined}>
        <MapTabs
          {...{
            tab,
            setTab,
            kg,
            count: types.length,
            lab: project || (window.javaEngine && practice && kg),
            indexed,
            project,
            table: !practice && !session.practiceSession,
            local:
              project || (window.javaEngine && practice && !session.hosted),
          }}
        />
        {!["project", "fuseki", "import", "rules"].includes(tab) && (
          <>
            <div className="grow" />
            <button
              disabled={!history[0].length}
              onClick={() => undo(0)}
              title="실행 취소"
            >
              <Undo2 />
            </button>
            <button
              disabled={!history[1].length}
              onClick={() => undo(1)}
              title="다시 실행"
            >
              <Redo2 />
            </button>
            <button
              className="restore"
              onClick={() =>
                revise({
                  kg: originalKG,
                  facts: original.map((v, i) => ({
                    ...v,
                    selected: facts[i].selected,
                  })),
                })
              }
            >
              AI 원안 복원
            </button>
          </>
        )}
      </div>
      {project && <GraphSource {...{ tab, pick: setTab, kg, indexed }} />}
      {project && ["import", "rules", "fuseki"].includes(tab) ? (
        <ProjectPanel
          key={tab}
          {...{
            tab,
            facts,
            ttl: result?.ttl,
            indexed,
            pick: setTab,
            onBusy: setChecking,
            issue: !selected
              ? "온톨로지에서 개념을 선택하세요."
              : result?.error,
            onImported: () => {
              session.indexed = true;
              mark(true);
            },
          }}
        />
      ) : tab === "fuseki" ? (
        <>
          <div className="mapGuide">
            <Info />
            카페 데이터를 로컬에 저장하고 조회해 보세요. 운영 서버에는 전송되지
            않습니다.
          </div>
          <LocalValidation
            practice
            hasKG={!!kg}
            previewKG={previewKG}
            onPreview={setPreviewKG}
            text={result?.ttl}
            onBusy={setChecking}
            linked={result?.linked}
            issue={
              !selected
                ? "온톨로지 탭에서 검증할 항목을 선택하세요."
                : result?.error
            }
          />
        </>
      ) : project && tab === "project" ? (
        <ProjectKG />
      ) : (
        <>
          <div className="mapGuide">
            <Info />
            {tab === "rules"
              ? "현재 초안 전체와 연습용 KG를 검사합니다. 시험과 추론 결과는 저장본에 추가되지 않습니다."
              : isKG && !kg
                ? "개별 사례가 있어야 지식 그래프를 그릴 수 있습니다."
                : isKG
                  ? practice
                    ? "주문을 바꿔 메뉴와 수량을 비교하거나 회원의 ＋를 눌러 다른 주문을 펼쳐 보세요."
                    : "문서에 등장한 개별 대상과 그 사이의 관계입니다."
                  : tab === "table"
                    ? "각 항목의 원문을 확인하고 반영할 항목을 선택하세요."
                    : "＋로 하위 개념을 펼치세요. 상자나 화살표를 누르면 근거를 보고 수정할 수 있습니다."}
          </div>
          {tab === "rules" ? (
            <CafeLab
              kg={kg}
              facts={facts}
              run={engine}
              visit={(i) => {
                F(i);
                pick("kg");
              }}
            />
          ) : (
            <div className={"graphSplit" + (isKG && !kg ? " noData" : "")}>
              {tab === "table" ? (
                <div className="tablePane reviewBody">
                  <table>
                    <thead>
                      <tr>
                        {["선택", "유형", "시작", "이름", "대상"].map((s) => (
                          <th key={s}>{s}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {facts.map((v, i) => (
                        <tr
                          key={i}
                          id={"candidate-" + i}
                          className={focus === i ? "picked" : ""}
                          onClick={() => choose(i)}
                        >
                          <td>
                            <input
                              aria-label={i + 1 + "행 선택"}
                              type="checkbox"
                              checked={v.selected}
                              onChange={() =>
                                change(i, { selected: !v.selected })
                              }
                            />
                          </td>
                          <td>{kinds[v.kind]}</td>
                          <td>{v.subject || "—"}</td>
                          <td>
                            <button onClick={() => choose(i)}>
                              {v.name || "상위 개념"}
                            </button>
                          </td>
                          <td>{v.object || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Graph
                  key={tab}
                  {...{ graph, choose, focus, kg: isKG, practice, facts }}
                />
              )}
              {isKG
                ? kg && (
                    <KGInspector
                      key={focus}
                      {...{
                        kg,
                        focus,
                        types,
                        facts,
                        sources,
                        practice,
                        original: originalKG,
                        change: changeKG,
                      }}
                    />
                  )
                : cur && (
                    <div className="proof" key={focus}>
                      <div className="proofHeading">
                        <b>{kinds[cur.kind]} 수정</b>
                        <label>
                          <input
                            type="checkbox"
                            checked={cur.selected}
                            onChange={() =>
                              change(focus, { selected: !cur.selected })
                            }
                          />
                          모델에 포함
                        </label>
                      </div>
                      <div className="editFields">
                        {cur.kind !== "class" &&
                          endpoint(
                            "subject",
                            cur.kind === "subclass"
                              ? "하위 개념"
                              : cur.kind === "data"
                                ? "소속 개념"
                                : "시작 개념",
                          )}
                        {cur.kind !== "subclass" && (
                          <label>
                            {kinds[cur.kind]} 이름
                            <input
                              value={cur.name}
                              onFocus={() => (renameStart.current = draft)}
                              onBlur={() => (renameStart.current = null)}
                              onChange={(e) =>
                                change(focus, { name: e.target.value })
                              }
                            />
                          </label>
                        )}
                        {cur.kind === "data" ? (
                          <label>
                            자료형
                            <select
                              value={cur.object}
                              onChange={(e) =>
                                change(focus, { object: e.target.value })
                              }
                            >
                              {datatypes.map((v) => (
                                <option key={v}>{v}</option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          cur.kind !== "class" &&
                          endpoint(
                            "object",
                            cur.kind === "subclass" ? "상위 개념" : "대상 개념",
                          )
                        )}
                        {cur.kind !== "subclass" && (
                          <label className="descField">
                            설명
                            <input
                              value={cur.description || ""}
                              placeholder="설명을 입력하세요"
                              onChange={(e) =>
                                change(focus, { description: e.target.value })
                              }
                            />
                          </label>
                        )}
                      </div>
                      {changed(cur, original[focus]) && (
                        <div className="quote">
                          AI 원안 · {label(original[focus])}{" "}
                          {original[focus].description}
                        </div>
                      )}
                      {cur.evidence.map((e, i) => (
                        <div className="quote" key={i}>
                          <small>
                            {e.origin} · {e.file} · {e.location}
                          </small>
                          <p>{e.line || session.quotes?.[focus]?.[i]}</p>
                        </div>
                      ))}
                    </div>
                  )}
            </div>
          )}
          <div className="mapBottom">
            {(error || result?.error) && (
              <div role="alert">{error || result.error}</div>
            )}
            {result?.linked?.length > 0 && (
              <small>
                관계에 필요한 개념 자동 포함 · {result.linked.join(", ")}
              </small>
            )}
            <div className="mapActions">
              <button
                className="outline"
                onClick={() =>
                  revise({
                    facts: facts.map((v) => ({ ...v, selected: !all })),
                  })
                }
              >
                {all ? "선택 해제" : "전체 선택"}
              </button>
              <b>
                온톨로지 {selected}/{facts.length}건
              </b>
              {kg && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!includeKG}
                    onChange={() => revise({ includeKG: !includeKG })}
                  />
                  {practice ? "가상 주문 KG" : "KG"} 포함
                </label>
              )}
              {!window.javaEngine && (
                <label>
                  <input
                    type="checkbox"
                    checked={trace}
                    onChange={() => T(!trace)}
                  />
                  원문 포함
                </label>
              )}
              <div className="grow" />
              <button
                disabled={busy || !!result?.error || !selected}
                className={window.javaEngine ? "outline" : "primary"}
                onClick={() => apply(false)}
              >
                <Check />
                {model ? "수정 반영" : "모델 확인"}
              </button>
              {window.javaEngine && (
                <button
                  className="primary"
                  disabled={busy || !selected || !!result?.error}
                  onClick={() => apply(true)}
                >
                  <Save />
                  {busy ? "저장 중…" : all ? "전체 저장" : "선택 저장"}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
