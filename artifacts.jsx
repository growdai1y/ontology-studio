import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  FileText,
  FileUp,
  Check,
  Download,
  WandSparkles,
  ArrowRight,
  BookOpen,
  Plus,
  ChevronDown,
} from "lucide-react";
import {
  kinds,
  datatypes,
  csv,
  extract,
  generate,
  combine,
} from "./extract.mjs";
import { Parser, Writer } from "n3";
async function send(kind, body, signal) {
  if (
    location.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(location.hostname)
  )
    throw Error("npm start로 실행한 로컬 편집기를 사용하세요.");
  const response = await fetch("/api/files/" + kind, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body,
    signal,
    redirect: "error",
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("v5 로컬 서버를 확인하세요.");
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
async function parse(f, signal) {
  const kind = f.name.split(".").pop().toLowerCase();
  if (!["txt", "md", "csv", "tsv", "pdf", "xlsx", "docx"].includes(kind))
    throw Error("지원하지 않는 형식입니다.");
  if (f.size > 10485760) throw Error("파일당 최대 10 MiB입니다.");
  let rows;
  if (!window.javaEngine && ["txt", "md", "csv", "tsv"].includes(kind)) {
    const text = new TextDecoder("utf8", { fatal: true }).decode(
      await f.arrayBuffer(),
    );
    if (text.length > 500000) throw Error("최대 50만 자입니다.");
    rows = ["csv", "tsv"].includes(kind)
      ? csv(text, kind === "csv" ? "," : "\t")
      : text
          .split(/\r?\n/)
          .map((s, i) => [i + 1 + "줄", [s]])
          .filter((r) => r[1][0].trim());
  } else rows = (await send(kind, f, signal)).records;
  if (!rows.length) throw Error("내용이 없습니다.");
  return rows.map(([location, cells]) => ({ file: f.name, location, cells }));
}
const example = () => [
  new File([REQ_TEXT], "requirements.txt"),
  new File([DICT_TEXT], "dictionary.csv"),
];
export default function Artifacts({
  q,
  base,
  name,
  commit,
  go,
  draft,
  setDraft,
}) {
  const [busy, B] = useState(""),
    [error, E] = useState(""),
    [provider, P] = useState("codex"),
    [chosen, C] = useState([]),
    [focus, F] = useState(0),
    [trace, T] = useState(false);
  const abort = useRef(),
    input = useRef();
  useEffect(() => () => abort.current?.abort(), []);
  const { facts, missed, files } = draft;
  const [serverResult, showResult] = useState(null);
  const pending = { changes: [], impact: [], linked: [], errors: [] };
  const request = useMemo(
    () => ({ facts, q, base, trace }),
    [facts, q, base, trace],
  );
  const result = useMemo(
    () =>
      window.javaEngine
        ? serverResult?.request === request
          ? serverResult
          : pending
        : generate(facts, q, base, trace),
    [request, serverResult],
  );
  async function engine(action, input, signal) {
    const res = await fetch("/api/" + action, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error);
    return data;
  }
  useEffect(() => {
    if (!window.javaEngine || !facts.some((v) => v.selected)) return;
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await engine(
          "merge",
          {
            facts,
            base,
            trace,
            ttl: new Writer({ format: "N-Triples" }).quadsToString(q),
          },
          c.signal,
        );
        if (!c.signal.aborted)
          showResult({
            ...data,
            q: new Parser().parse(data.ttl),
            request,
            changes: { length: data.added },
            errors: [],
          });
      } catch (e) {
        if (!c.signal.aborted)
          showResult({ ...pending, request, errors: [e.message] });
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [request]);
  const selected = facts.filter((v) => v.selected).length,
    cur = facts[focus];
  const local = (v) => v.evidence.some((e) => !e.origin.includes("AI"));
  const all = facts.filter(local).every((v) => v.selected);
  function revise(facts) {
    setDraft({ ...draft, facts });
  }
  function change(i, attrs) {
    revise(facts.map((v, j) => (i === j ? { ...v, ...attrs } : v)));
  }
  async function analyze(list) {
    if (!list.length || busy) return;
    if (
      list.length > 10 ||
      new Set(list.map((v) => v.name)).size !== list.length
    )
      return E("서로 다른 파일명으로 최대 10개를 선택하세요.");
    if (facts.length && !confirm("현재 검토 목록을 새 분석으로 교체할까요?"))
      return;
    const c = (abort.current = new AbortController());
    E("");
    let records = [],
      suggestions = [],
      warning = "";
    try {
      for (const file of list) {
        B(file.name + " 읽는 중");
        try {
          records.push(...(await parse(file, c.signal)));
        } catch (e) {
          throw Error(file.name + " · " + e.message);
        }
        if (c.signal.aborted) return;
        if (
          records.length > 5000 ||
          records.reduce((s, r) => s + r.cells.join("").length, 0) > 500000
        )
          throw Error("합계 5,000행, 50만 자까지 지원합니다.");
      }
      C([]);
      T(false);
      if (c.signal.aborted) return;
      const out = window.javaEngine
        ? await engine("extract", { records }, c.signal)
        : extract(records, suggestions);
      setDraft({
        ...out,
        records,
        files: list.map((v) => v.name),
        count: records.length,
        warning,
      });
      F(0);
    } catch (e) {
      if (!c.signal.aborted) E(e.message);
    } finally {
      B("");
    }
  }
  function impactOK() {
    return (
      !result.impact.length ||
      confirm(
        "기존 속성의 정의역 또는 범위를 추가합니다. 이 속성을 사용한 기존 개체에도 영향을 줍니다. 계속할까요?\n" +
          result.impact.join("\n"),
      )
    );
  }
  async function cli() {
    const records = chosen.map((i) => draft.snippets[i]);
    if (records.length > 60 || JSON.stringify(records).length > 8000)
      return E("한 번에 최대 60행, 8,000자를 선택하세요.");
    if (
      !confirm(
        provider +
          " CLI가 선택한 " +
          chosen.length +
          "행을 로그인된 AI 서비스로 전송합니다. 사용량이 차감될 수 있습니다. 계속할까요?",
      )
    )
      return;
    const c = (abort.current = new AbortController());
    B(provider + " 분석 중");
    E("");
    try {
      const res = await send(
        "ai",
        JSON.stringify({ provider, records }),
        c.signal,
      );
      const aiRows = res.facts.map((v) => ({ ...v, row: chosen[v.row] }));
      const extra = extract(draft.records, aiRows)
        .facts.filter((v) => v.evidence.some((e) => e.origin === "AI"))
        .map((v) => ({
          ...v,
          evidence: v.evidence
            .filter((e) => e.origin === "AI")
            .map((e) => ({ ...e, origin: provider + " AI" })),
        }));
      const merged = combine([...facts, ...extra]);
      if (!extra.length) E("원문 대조를 통과한 AI 후보가 없습니다.");
      setDraft({ ...draft, facts: merged });
      C([]);
    } catch (e) {
      if (!c.signal.aborted) E(e.message);
    } finally {
      B("");
    }
  }
  const disabled =
    !!busy || !selected || result.errors.length > 0 || !result.changes.length;
  function apply() {
    if (
      !confirm(
        "선택한 후보 " +
          selected +
          "건을 현재 온톨로지에 반영할까요?" +
          (trace
            ? " 파일명과 원문도 포함됩니다."
            : " 파일명과 위치가 기록됩니다."),
      )
    )
      return;

    if (!impactOK()) return;
    commit(result.q);
    revise(facts.map((v) => ({ ...v, selected: false })));
  }
  function download() {
    if (!impactOK()) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([new Writer({ format: "N-Triples" }).quadsToString(result.q)], {
        type: "text/turtle",
      }),
    );
    a.download = "reviewed-model.ttl";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="workspace artifacts">
      <div className="panel">
        <div className="bar">
          <h2>
            <BookOpen />
            {draft.review ? "스킬 후보 검토" : "산출물에서 온톨로지 생성"}
            {window.javaEngine && <small>Java 21</small>}
          </h2>
          <div className="grow" />
          <button disabled={!!busy} onClick={() => analyze(example())}>
            <FileText />
            예제 분석
          </button>
          <button
            className="primary"
            disabled={!!busy}
            onClick={() => input.current.click()}
          >
            <FileUp />
            산출물 선택
          </button>
        </div>
        <input
          type="file"
          aria-label="산출물 파일"
          ref={input}
          multiple
          hidden
          accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.tsv"
          onChange={(e) => {
            analyze([...e.target.files]);
            e.target.value = "";
          }}
        />
        {draft.review ? (
          <p className="sessionNotice">
            {files[0]} · 행을 눌러 수정한 뒤 선택하고 ‘현재 모델에 반영’을
            누르세요. 확정본은 상단에서 검토 폴더에 따로 저장할 수 있습니다.
          </p>
        ) : (
          <div
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              analyze([...e.dataTransfer.files]);
            }}
          >
            {busy ? (
              <button onClick={() => abort.current.abort()}>
                {busy} · 중단
              </button>
            ) : (
              <button onClick={() => input.current.click()}>
                <FileUp />
                {files.length
                  ? files.join(" · ")
                  : "요구사항정의서나 용어사전을 여기에 놓으세요"}
              </button>
            )}
            <small>
              텍스트 PDF · DOCX · XLSX · CSV · TSV · TXT · MD / 파일당 10 MiB,
              최대 10개
            </small>
          </div>
        )}
        <div className="bar">
          <small>
            {window.javaEngine
              ? "AI 보완 분석은 Codex 또는 Claude 대화에서 $ontology 스킬로 요청하세요."
              : "기본 분석은 로컬 문장 규칙과 표 머리글을 사용합니다."}
          </small>
          <div className="grow" />
          {files.length > 0 && (
            <button
              disabled={!!busy}
              onClick={() => {
                setDraft({ facts: [], files: [], missed: [] });
                F(0);
                E("");
                C([]);
              }}
            >
              검토 목록 지우기
            </button>
          )}
        </div>
        {!window.javaEngine && draft.records && (
          <details className="ai">
            <summary>AI 추가 분석 · Codex CLI / Claude CLI</summary>
            <p>
              전송할 행만 선택하세요. 문서 이름과 위치는 제외합니다. 선택한
              텍스트는 해당 CLI가 사용하는 AI 서비스에서 처리됩니다.
            </p>
            <div className="missed">
              {draft.snippets.map(
                (s, i) =>
                  s && (
                    <label key={i}>
                      <input
                        disabled={!!busy}
                        type="checkbox"
                        checked={chosen.includes(i)}
                        onChange={(e) =>
                          C(
                            e.target.checked
                              ? [...chosen, i]
                              : chosen.filter((v) => v !== i),
                          )
                        }
                      />{" "}
                      {s}
                    </label>
                  ),
              )}
            </div>
            <div className="bar">
              <select
                disabled={!!busy}
                aria-label="AI 서비스"
                value={provider}
                onChange={(e) => P(e.target.value)}
              >
                <option value="codex">Codex CLI</option>
                <option value="claude">Claude CLI</option>
              </select>
              <button
                className="primary"
                disabled={!!busy || !chosen.length}
                onClick={cli}
              >
                선택한 {chosen.length}행 분석
              </button>
            </div>
          </details>
        )}
        <details>
          <summary>지원하는 문서 예시와 추출 범위</summary>
          <p>
            표 머리글은 ‘유형, 이름, 시작, 대상, 설명’ 또는 ‘테이블명, 컬럼명,
            데이터타입, 설명’을 사용하세요. 텍스트 예시로는 ‘회원은 주문을
            생성한다.’, ‘주문의 금액은 정수이다.’가 있습니다. 관계는 정의역과
            범위로 제안합니다. 수량과 의무 조건은 자동 적용되지 않습니다.
            스캔본은 OCR이 필요합니다.
          </p>
        </details>
        {(error || draft.warning) && (
          <p role="alert">{error || draft.warning}</p>
        )}
      </div>
      {files.length > 0 && (
        <>
          <div className="panel">
            <div className="bar">
              <h2>
                후보 검토 <small>{facts.length}건</small>
              </h2>
              <div className="grow" />
              <small>
                {draft.review ? (
                  "프로젝트 검토표"
                ) : (
                  <>
                    본문 {draft.count}행 · 미추출 {missed.length}행
                  </>
                )}
              </small>
              <button
                onClick={() =>
                  revise(
                    facts.map((v) => ({
                      ...v,
                      selected: local(v) ? !all : v.selected,
                    })),
                  )
                }
              >
                {all ? "규칙 후보 해제" : "규칙 후보 선택"}
              </button>
            </div>
            <div className="reviewBody">
              <div className="grid">
                <table>
                  <thead>
                    <tr>
                      <th>선택</th>
                      <th>유형</th>
                      <th>시작</th>
                      <th>이름</th>
                      <th>대상</th>
                      <th>근거</th>
                    </tr>
                  </thead>
                  <tbody>
                    {facts.map((v, i) => (
                      <tr
                        key={i}
                        className={i === focus ? "picked" : ""}
                        onClick={() => F(i)}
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
                          <button onClick={() => F(i)}>
                            {v.name || "상위 클래스"}
                          </button>
                        </td>
                        <td>
                          {v.kind === "data" && v.object === "date"
                            ? "date → string"
                            : v.object || "—"}
                        </td>
                        <td>
                          {!local(v) ? "AI · " : ""}
                          {v.evidence.length}건
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!facts.length && (
                  <p>자동 추출할 후보가 없습니다. 미추출 행을 확인하세요.</p>
                )}
              </div>
              {cur && (
                <div className="proof">
                  <b>
                    {focus + 1}행 · {kinds[cur.kind]} 수정
                  </b>
                  {cur.kind !== "class" && (
                    <label>
                      시작 클래스
                      <input
                        value={cur.subject}
                        onChange={(e) =>
                          change(focus, { subject: e.target.value })
                        }
                      />
                    </label>
                  )}
                  {cur.kind !== "subclass" && (
                    <label>
                      이름
                      <input
                        value={cur.name}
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
                    cur.kind !== "class" && (
                      <label>
                        대상 클래스
                        <input
                          value={cur.object}
                          onChange={(e) =>
                            change(focus, { object: e.target.value })
                          }
                        />
                      </label>
                    )
                  )}
                  {cur.kind !== "subclass" && (
                    <label>
                      설명
                      <input
                        value={cur.description}
                        onChange={(e) =>
                          change(focus, { description: e.target.value })
                        }
                      />
                    </label>
                  )}
                  {cur.evidence.map((e, i) => (
                    <div className="quote" key={i}>
                      <small>
                        {e.origin} · {e.file} · {e.location}
                      </small>
                      <p>{e.line}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {missed.length > 0 && (
              <details>
                <summary>미추출 원문 확인 · {missed.length}행</summary>
                <div className="missed">
                  {missed.map((v, i) => (
                    <p key={i}>
                      <small>
                        {v.file} · {v.location}
                      </small>{" "}
                      {v.cells.join(" | ")}
                    </p>
                  ))}
                </div>
              </details>
            )}
          </div>
          <div className="panel apply">
            <div className="bar">
              <b>
                선택 {selected}건 · 새 RDF 문장 {result.changes.length}개
              </b>
              <div className="grow" />
              <label>
                <input
                  type="checkbox"
                  disabled={draft.review}
                  checked={trace}
                  onChange={(e) => T(e.target.checked)}
                />{" "}
                {draft.review ? "근거 위치만 저장" : "파일명·위치 외 원문 포함"}
              </label>
              <button
                className="outline"
                disabled={disabled}
                onClick={download}
              >
                <Download />
                병합본 TTL
              </button>
              <button disabled={disabled} className="primary" onClick={apply}>
                <Check />
                현재 모델에 반영
              </button>
            </div>
            {result.linked.length > 0 && (
              <small>
                관계에 필요한 클래스도 생성하거나 재사용합니다 ·{" "}
                {result.linked.join(", ")}
              </small>
            )}
            {result.impact.map((a) => (
              <p role="alert" key={a}>
                기존 속성 전역 제약 추가 · {a}
              </p>
            ))}
            {result.errors.map((e) => (
              <p key={e} role="alert">
                {e}
              </p>
            ))}
            {window.javaEngine &&
            selected > 0 &&
            serverResult?.request !== request ? (
              <p>Java 엔진에서 변경 사항 계산 중…</p>
            ) : null}
            {(!window.javaEngine || serverResult?.request === request) &&
              selected > 0 &&
              !result.errors.length &&
              !result.changes.length && <p>이미 반영된 내용입니다.</p>}
          </div>
        </>
      )}
    </div>
  );
}
