import { useTiming, RunProgress } from "./timing.jsx";
import React, { useRef, useState } from "react";
import {
  FolderOpen,
  FileText,
  FileSpreadsheet,
  ArrowRight,
  ArrowLeft,
  CloudUpload,
  Coffee,
  Sparkles,
  Check,
  LoaderCircle,
  Download,
  ChevronDown,
  X,
  Plus,
  BookOpen,
} from "lucide-react";
import { picked, dropped } from "./intakeFiles.js";
import { csv, extract, generate } from "./extract.mjs";
import { citations, practiceData } from "./kg.mjs";
import reference from "./examples/practice/cafe-reference.json";

export const examples = PRACTICE_FILES;
const java = !!window.javaEngine;
async function request(url, data, binary = false) {
  const res = await fetch("/api/" + url, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": binary ? "application/octet-stream" : "application/json",
    },
    body: binary ? data : JSON.stringify(data),
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error(
      "로컬 서버가 응답하지 않습니다. Ontology Studio를 다시 열어 주세요.",
    );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "요청을 처리하지 못했습니다.");
  return result;
}

async function parse(f, name) {
  const kind = f.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
  if (!["txt", "md", "csv", "tsv", "pdf", "xlsx", "docx"].includes(kind))
    throw Error("지원하지 않는 형식입니다.");
  let rows;
  if (!window.javaEngine && ["txt", "md", "csv", "tsv"].includes(kind)) {
    const text = new TextDecoder("utf8", { fatal: true }).decode(
      await f.arrayBuffer(),
    );
    rows = ["csv", "tsv"].includes(kind)
      ? csv(text, kind === "csv" ? "," : "\t")
      : text
          .split(/\r?\n/)
          .map((s, i) => [i + 1 + "줄", [s]])
          .filter((r) => r[1][0].trim());
  } else rows = (await request("files/" + kind, f, true)).records;
  if (!rows.length) throw Error("내용이 없습니다.");
  return rows.map(([location, cells]) => ({ file: name, location, cells }));
}

function Cafe() {
  return (
    <svg className="cafe" viewBox="0 0 320 218" fill="none" aria-hidden="true">
      <ellipse cx="161" cy="184" rx="127" ry="15" fill="#d6dfce" />
      <circle cx="163" cy="111" r="95" fill="#d6e9dc" />
      <g stroke="#33665f" strokeWidth="1.7" strokeDasharray="4 5">
        <path d="M59 92V54H107M218 41H266V108M251 65H177V113" />
      </g>
      <g
        stroke="#173f38"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g transform="translate(185 61) rotate(11)">
          <path
            d="M0 0H83V113L76 107L69 113L62 107L55 113L48 107L41 113L34 107L27 113L20 107L13 113L6 107L0 113Z"
            fill="#fffdf3"
          />
          <path
            d="M17 18H48M17 31H67M17 50H40M59 50H67M17 61H34M59 61H67M17 81H67M53 93H67"
            strokeWidth="3"
          />
          <path
            d="M17 40H67M17 72H67"
            strokeWidth="1.2"
            strokeDasharray="2 4"
          />
        </g>
        <path d="M83 51L96 182Q147 197 195 182L207 51" fill="#fffdf3" />
        <path d="M89 87H202L196 155H95Z" fill="#137463" />
        <path
          d="M102 157L103 177M93 59L95 80"
          stroke="#abc9b7"
          strokeWidth="5"
        />
        <path d="M82 44L87 26Q145 18 204 26L210 44Z" fill="#316259" />
        <rect x="75" y="40" width="140" height="15" rx="5" fill="#173f38" />
        <path d="M92 33L99 32H123" stroke="#8db6a6" />
        <ellipse
          cx="146"
          cy="121"
          rx="16"
          ry="22"
          fill="#f8d896"
          transform="rotate(38 146 121)"
        />
        <path d="M159 104C141 111 153 132 132 138" />
        <circle cx="58" cy="52" r="10" fill="#ffba6b" />
        <circle cx="266" cy="41" r="9" fill="#fffdf3" />
        <path d="M42 158Q42 120 78 128Q109 126 110 157" fill="#ffbe75" />
        <path
          d="M35 148L49 178Q73 187 101 178L114 148Q79 157 35 148Z"
          fill="#e78649"
        />
        <path d="M53 154L59 174M71 157L73 177M94 155L89 175M62 136L65 138M83 137L87 135" />
        <circle cx="264" cy="151" r="28" fill="#ffcc72" />
        <path d="M252 151L261 160L277 142" strokeWidth="5" />
        <path d="M34 94H49M41 87V102M286 76H298M292 70V82" />
      </g>
    </svg>
  );
}

export function Steps({ stage }) {
  return (
    <ol className="journey">
      {["산출물 준비", "AI로 생성", "그래프 검토", "모델 저장"].map((t, i) => (
        <li
          key={t}
          aria-current={stage === i ? "step" : undefined}
          className={i < stage ? "done" : ""}
        >
          <b>{i < stage ? <Check /> : i + 1}</b>
          {t}
        </li>
      ))}
    </ol>
  );
}

function Start({
  load,
  drop,
  pick,
  pickFolder,
  busy,
  hosted,
  start,
  test,
  reuseOption,
}) {
  return (
    <>
      <h1>어떤 산출물로 시작할까요?</h1>
      <p>문서에서 개념과 관계를 찾아 온톨로지로 연결합니다.</p>
      <div
        className="uploadZone"
        aria-label="내 산출물 업로드"
        onDragOver={(e) => e.preventDefault()}
        onDrop={drop}
      >
        <CloudUpload />
        <b>내 산출물 업로드</b>
        <span>
          파일이나 폴더를 끌어 놓으세요. 하위 폴더의 지원 문서도 함께 읽습니다.
        </span>
        <div className="uploadActions">
          <button className="outline" disabled={busy} onClick={pick}>
            <FileText />
            파일 선택
          </button>
          <button className="primary" disabled={busy} onClick={pickFolder}>
            <FolderOpen />
            폴더 선택
          </button>
        </div>
        <small>PDF · DOCX · XLSX · CSV · TSV · TXT · MD</small>
      </div>
      <p className="privacy">
        {hosted
          ? "파일은 비공개 Cloud 작업 공간에서 읽습니다."
          : "업로드한 파일은 로컬에서 읽습니다."}{" "}
        다음 단계에서 AI에 보낼 내용을 확인할 수 있습니다.
      </p>
      <details className="practiceExample">
        <summary>
          <span className="eyebrow">
            <Coffee /> 예제
          </span>
          카페 주문으로 배우기
        </summary>
        <div className="lesson">
          <div>
            <p>
              이번 달에 누가 VIP고객이 될까요?
              <br />
              카페 문서로 온톨로지를 만들고, 월 10만 원 기준으로 VIP를
              찾아보세요.
            </p>
            {reuseOption}
            <div className="practiceActions">
              <button className="primary" disabled={busy} onClick={start}>
                <Sparkles /> AI로 연습 시작
              </button>
              <button
                className="peek"
                disabled={busy}
                onClick={() =>
                  load(
                    examples.map((v) => new File([v.text], v.name)),
                    true,
                  )
                }
              >
                파일 먼저 보기 <ArrowRight />
              </button>
            </div>
            <small className="practiceHint">
              연습 파일 3개만 분석합니다. AI 사용량이 차감될 수 있습니다.
            </small>
          </div>
          <Cafe />
        </div>
      </details>
      {java && (
        <div className="offlineTest">
          <button disabled={busy} onClick={test}>
            <BookOpen />
            AI 없이 기능 테스트
          </button>
          카페 예시 답안으로 그래프와 검증 기능을 바로 확인합니다.
        </div>
      )}
    </>
  );
}

function PracticeJob({ timing, job, error, onAction, busy }) {
  const [seconds, tick] = useState(0);
  React.useEffect(() => {
    const update = () =>
      tick(Math.max(0, Math.floor((Date.now() - job.started) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [job.started]);
  const failed = job.phase === "failed" || timing?.stage === "failed";
  const local = ["validation", "graph", "done"].includes(timing?.stage);
  const slow = seconds >= 90;
  const title = failed
    ? "카페 주문 분석을 마치지 못했습니다"
    : local
      ? "카페 주문 그래프를 준비하고 있습니다"
      : job.phase === "connecting"
        ? "현재 대화에 연결하고 있습니다"
        : "카페 주문의 개념과 관계를 찾고 있습니다";
  return (
    <div className="intake">
      <div className="intakeBody">
        <Steps stage={1} />
        <section className="practiceJob">
          <b className="eyebrow">
            <Coffee /> Practice · 카페 주문
          </b>
          <h1>{title}</h1>
          <p>
            {failed
              ? "다시 시도하거나 미리 만든 예시로 연습을 계속하세요."
              : "분석과 원문 대조가 끝나면 이 패널에 그래프가 열립니다."}
          </p>
          <div className="practiceStatus" role="status">
            {failed ? <X /> : <LoaderCircle className="turn" />}
            <b>
              {failed
                ? "생성 중단"
                : local
                  ? "Java에서 처리 중"
                  : job.phase === "conversation"
                    ? "현재 대화에서 분석 중"
                    : job.phase === "cli"
                      ? "로컬 Codex에서 분석 중"
                      : "현재 대화 연결 확인 중"}
            </b>
            <span>{job.selected.length}행 선택</span>
            {!failed && <span aria-live="off">{seconds}초 경과</span>}
          </div>
          <RunProgress timing={timing} />
          {failed && error && (
            <details>
              <summary>오류 내용 보기</summary>
              <p>{error}</p>
            </details>
          )}
          <div className="practiceActions">
            {(failed || slow) && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => onAction("retry")}
              >
                <Sparkles />
                다시 시도
              </button>
            )}
            <button
              className="peek"
              disabled={busy}
              onClick={() => onAction("example")}
            >
              <BookOpen />
              미리 만든 예시 답안 보기
            </button>
            <button disabled={busy} onClick={() => onAction("cancel")}>
              {failed ? "시작 화면" : "연습 중단"}
            </button>
          </div>
          <small className="practiceHint">
            예시 답안은 연습 자료 전체로 미리 만든 모델입니다.
          </small>
        </section>
        <small id="waiting" role="status" />
      </div>
    </div>
  );
}

export default function Intake({ setDraft, base, session }) {
  const input = useRef(),
    folderInput = useRef();
  const [report, setReport] = useState(null);
  const pickFolder = () => folderInput.current.click();
  function drop(e) {
    e.preventDefault();
    if (!busy) load(dropped(e.dataTransfer), false, docs, false, true);
  }
  const [docs, setDocs] = useState([]),
    [practice, setPractice] = useState(false),
    [snippets, setSnippets] = useState([]),
    [selected, select] = useState([]),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [handoff, setHandoff] = useState(session.pending),
    [failed, setFailed] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const records = docs.flatMap((d) => d.records);
  const available = snippets.flatMap((s, i) => (s ? [i] : []));
  const chosen = new Set(selected);
  const byFile = new Map();
  for (const i of available) {
    const name = records[i].file;
    if (!byFile.has(name)) byFile.set(name, []);
    byFile.get(name).push(i);
  }
  const texts = selected.map((i) => snippets[i]);
  const multiRequest =
    texts.length > 300 || texts.reduce((sum, t) => sum + t.length, 0) > 50000;
  const subset = [],
    indices = [];
  if (java && !practice) {
    const files = new Set(selected.map((i) => records[i].file));
    records.forEach((row, i) => {
      if (chosen.has(i)) indices.push(subset.length);
      else if (snippets[i] || !files.has(row.file)) return;
      subset.push(row);
    });
  }
  const [pages, setPages] = useState(new Map());
  const pageSize = 100;
  const [expanded, expand] = useState(new Set());
  const pick = () => input.current.click();

  const [fresh, setFresh] = useState(false);
  const reuseOption = java && (
    <label className="freshOption">
      <input
        type="checkbox"
        checked={fresh}
        disabled={!!busy}
        onChange={(e) => setFresh(e.target.checked)}
      />
      새로 분석 <small>같은 입력은 저장된 AI 초안을 다시 사용합니다.</small>
    </label>
  );
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(null);
  const job =
    starting &&
    (!session.practiceJob || starting.started > session.practiceJob.started)
      ? starting
      : session.practiceJob;
  const timing = useTiming(
    java && !!(running || job || handoff),
    session.timing,
  );
  async function startPractice(selection, action = "start") {
    if (busy) return;
    if (!java) {
      return load(
        examples.map((v) => new File([v.text], v.name)),
        true,
        [],
        true,
      );
    }
    if (
      action === "example" &&
      job?.phase !== "failed" &&
      timing?.stage !== "failed" &&
      !confirm("진행 중인 분석을 닫고 미리 만든 예시 답안을 열까요?")
    )
      return;
    setError("");
    setRunning(true);
    setBusy("연습을 준비하고 있습니다");
    try {
      if (action !== "start" && action !== "test") await request("new", {});
      if (action === "cancel") return location.reload();
      const result = await request(
        "practice",
        action === "example" || action === "test"
          ? { reference: true }
          : { selected: selection, fresh: fresh || action === "retry" },
      );
      if (result.facts) return location.reload();
      setStarting(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setRunning(false);
      setBusy("");
    }
  }
  async function load(
    list,
    sample = false,
    retain = docs,
    auto = false,
    folder = false,
  ) {
    if (busy) return;
    setError("");
    setFailed(false);
    setHandoff("");
    setReport(null);
    setBusy("문서를 찾고 있습니다");
    try {
      const files = folder ? await list : picked(list);
      if (folder && !files.length) throw Error("폴더에 읽을 파일이 없습니다.");
      if (folder) {
        const order = new Intl.Collator("ko", { numeric: true });
        files.sort((a, b) => order.compare(a.name, b.name));
      }
      const names = new Set(retain.map((d) => d.name));
      const next = [...retain],
        skipped = [];
      let count = 0;
      for (const { file, name, error } of files) {
        setBusy(`문서를 읽고 있습니다 · ${++count}/${files.length}`);
        try {
          if (error) throw Error(error);
          if (names.has(name)) throw Error("이미 추가한 경로입니다.");
          if (file.name.startsWith("~$"))
            throw Error("Office 임시 파일입니다.");
          const records = await parse(file, name);
          const { snippets } = java
            ? await request("preview", { records })
            : extract(records, [], true);
          if (!snippets.some((s) => s?.trim()))
            throw Error(
              "분석할 본문이 없습니다. 표 머리글이나 OCR 처리를 확인하세요.",
            );
          next.push({ name, records, snippets });
          names.add(name);
        } catch (e) {
          if (sample) throw Error(name + " · " + e.message);
          const reason = /[가-힣]/.test(e.message)
            ? e.message
            : "문서를 읽지 못했습니다. 파일 손상, 암호 설정 또는 읽기 권한을 확인하세요.";
          skipped.push({ name, reason });
        }
      }
      if (folder || skipped.length)
        setReport({ added: next.length - retain.length, skipped });
      if (files.length && next.length === retain.length) return;
      const rows = next.flatMap((d) => d.records);
      const out = { snippets: next.flatMap((d) => d.snippets) };
      setPages(new Map());
      setDocs(next);
      setPractice(sample);
      setSnippets(out.snippets);
      const ids = out.snippets.flatMap((s, i) => (s ? [i] : []));
      const retained = new Set(retain.flatMap((d) => d.records));
      const checked = new Set(selected.map((i) => records[i]));
      if (auto && ids.length)
        await design("codex", {
          docs: next,
          records: rows,
          selected: ids,
          available: ids,
          texts: ids.map((i) => out.snippets[i]),
          practice: true,
        });
      select(ids.filter((i) => !retained.has(rows[i]) || checked.has(rows[i])));
      if (next.length && !ids.length)
        throw Error(
          "분석할 본문이 없습니다. 표 머리글이나 스캔 문서의 OCR 처리를 확인하세요.",
        );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  const draftInput = { docs, records, selected, available, texts, practice };
  async function design(
    mode,
    { docs, records, selected, available, texts, practice } = draftInput,
  ) {
    if (busy || !selected.length) return;
    setError("");
    setFailed(false);
    setHandoff("");
    setRunning(true);
    const example = mode === "reference";
    setBusy(
      mode === "assistant"
        ? "대화에서 사용할 문서를 준비하고 있습니다"
        : example
          ? "예시 답안의 근거를 확인하고 있습니다"
          : "Codex가 개념과 관계를 설계하고 있습니다",
    );
    try {
      if (java) {
        // Keep table headers for the selected documents, without forwarding unchecked text.
        if (!practice) {
          selected = indices;
          records = subset;
        }
        const data = await request(
          mode === "assistant" ? "assistant" : "generate",
          { records, selected, practice, fresh, reference: example },
        );
        if (data.facts) return location.reload();
        if (mode === "assistant") {
          setHandoff(data);
          return;
        }
        throw Error(data.error || "검토 폴더를 열지 못했습니다.");
      }
      const output = example
        ? reference
        : await request(
            "files/ai",
            JSON.stringify({ records: texts, provider: "codex" }),
            true,
          );
      const ai = output.facts.map((v) => ({ ...v, row: selected[v.row] }));
      const facts = extract(records, ai, true).facts.map((v) => ({
        ...v,
        evidence: v.evidence.map((e) => ({
          ...e,
          origin: example ? "Codex 예시" : "Codex AI",
        })),
      }));
      if (!facts.length)
        throw Error(
          "원문 대조를 통과한 AI 후보가 없습니다. 분석할 근거를 확인하세요.",
        );
      const check = generate(
        facts.map((v) => ({ ...v, selected: true })),
        [],
        base,
      );
      if (check.errors.length) throw Error(check.errors.join(" · "));
      const demo = practice && selected.length === available.length;
      const kg = demo ? practiceData(facts) : citations(output.kg, texts);
      setDraft({
        kg,
        originalKG: kg,
        includeKG: false,
        kgSources: demo
          ? null
          : selected.map((i, j) => ({
              file: records[i].file,
              location: records[i].location,
              text: texts[j],
            })),
        facts: facts.map((v) => ({ ...v, selected: true })),
        original: facts,
        files: docs.map((d) => d.name),
        source: example ? "reference" : demo ? "practice" : "codex",
      });
    } catch (e) {
      setError(e.message);
      setFailed(true);
    } finally {
      setRunning(false);
      setBusy("");
    }
  }
  if (job)
    return (
      <>
        <PracticeJob
          timing={timing}
          job={job}
          error={session.practiceError}
          onAction={(action) => startPractice(job.selected, action)}
          busy={!!busy}
        />
        {error && <p role="alert">{error}</p>}
      </>
    );
  if (handoff) {
    const instruction =
      "현재 열려 있는 Ontology Studio에서 " +
      JSON.stringify(handoff.input) +
      " 폴더의 snippets.json으로 전체 모델을 설계하고 complete 명령으로 " +
      JSON.stringify(handoff.review) +
      " 검토 패널에 반영해 줘.";
    return (
      <div className="intake">
        <div className="intakeBody">
          <Steps stage={1} />
          <h1>AI에 보낼 산출물을 준비했습니다</h1>
          <section className="handoff">
            <RunProgress timing={timing} />
            <p>
              현재 대화에서 작업 중이면 이 패널을 그대로 두세요. 초안 검증이
              끝나면 온톨로지 그래프가 자동으로 열립니다.
            </p>
            <b>
              대화가 끝났거나 생성이 시작되지 않으면 아래 요청을 같은 대화에
              보내세요.
            </b>
            <p className="instruction">{instruction}</p>
            <div className="bar">
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(instruction);
                    setCopyStatus("복사했습니다");
                  } catch {
                    setCopyStatus("위 요청을 선택해 복사하세요.");
                  }
                }}
              >
                {copyStatus || "요청 복사"}
              </button>
              <button
                onClick={async () => {
                  if (
                    !confirm(
                      "새 산출물로 시작할까요? 진행 중인 결과는 이전 검토 폴더에 남습니다.",
                    )
                  )
                    return;
                  try {
                    await request("new", {});
                    location.reload();
                  } catch (e) {
                    setError(e.message);
                  }
                }}
              >
                다른 산출물로 시작
              </button>
            </div>
          </section>
          {error && <p role="alert">{error}</p>}
          <small id="waiting" role="status" />
        </div>
      </div>
    );
  }
  return (
    <div className="intake">
      <div className="intakeBody">
        <Steps stage={docs.length ? 1 : 0} />
        <input
          hidden
          multiple
          type="file"
          ref={input}
          aria-label="산출물 파일"
          accept=".txt,.csv,.tsv,.md,.docx,.pdf,.xlsx"
          onChange={(e) => {
            if (e.target.files.length) load([...e.target.files]);
            e.target.value = "";
          }}
        />
        <input
          type="file"
          multiple
          hidden
          webkitdirectory=""
          ref={folderInput}
          aria-label="산출물 폴더"
          onChange={(e) => {
            if (e.target.files.length)
              load(picked(e.target.files), false, docs, false, true);
            e.target.value = "";
          }}
        />
        {report && (
          <div className="uploadReport">
            <div role="status">
              문서 {report.added}개 추가 · {report.skipped.length}개 건너뜀
            </div>
            {!!report.skipped.length && (
              <details>
                <summary>건너뛴 파일과 이유</summary>
                <ul>
                  {report.skipped.map(({ name, reason }, i) => (
                    <li key={i}>
                      <b>{name}</b> · {reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {!docs.length ? (
          <Start
            start={() => startPractice()}
            test={() => startPractice(undefined, "test")}
            reuseOption={reuseOption}
            hosted={session.hosted}
            load={load}
            drop={drop}
            pickFolder={pickFolder}
            busy={!!busy}
            pick={pick}
          />
        ) : (
          <>
            <button
              className="backLink"
              disabled={!!busy}
              onClick={() => load([], false, [])}
            >
              <ArrowLeft />
              시작 화면
            </button>
            <h1>{practice ? "카페 주문 산출물" : "업로드한 산출물"}</h1>
            <p>
              {practice
                ? "Practice · 문서를 펼쳐 ‘회원은 주문을 생성한다’가 어느 파일에 있는지 찾아보세요."
                : "파일별로 선택하거나 문서를 펼쳐 AI에 보낼 행을 선택하세요."}
            </p>
            <div className="fileList">
              {docs.map((d, index) => {
                const rows = byFile.get(d.name) || [];
                const page = pages.get(d.name) || 0;
                const movePage = (to) =>
                  setPages((prev) => new Map(prev).set(d.name, to));
                const selectedCount = rows.filter((i) => chosen.has(i)).length;
                const Icon = d.name.endsWith(".txt")
                  ? FileText
                  : FileSpreadsheet;
                return (
                  <div
                    key={d.name}
                    className={"docItem" + (practice ? "" : " selectable")}
                  >
                    {!practice && (
                      <input
                        type="checkbox"
                        className="docToggle"
                        disabled={!!busy}
                        aria-label={d.name + " 전체 선택"}
                        checked={selectedCount === rows.length}
                        ref={(el) => {
                          if (el)
                            el.indeterminate =
                              selectedCount > 0 && selectedCount < rows.length;
                        }}
                        onChange={(e) => {
                          const updated = new Set(selected);
                          for (const i of rows)
                            if (e.target.checked) updated.add(i);
                            else updated.delete(i);
                          select([...updated].sort((a, b) => a - b));
                        }}
                      />
                    )}
                    <details
                      onToggle={(e) => {
                        const open = e.currentTarget.open;
                        if (records.length <= 1000) return;
                        expand((prev) => {
                          const copy = new Set(prev);
                          if (open) copy.add(d.name);
                          else copy.delete(d.name);
                          return copy;
                        });
                      }}
                    >
                      <summary>
                        <Icon />
                        <b>{d.name}</b>
                        <small>
                          {selectedCount} / {rows.length}행
                        </small>
                        <ChevronDown />
                      </summary>
                      {rows.length > pageSize && (
                        <div className="sourcePages">
                          <button
                            disabled={!page}
                            onClick={() => movePage(page - 1)}
                          >
                            이전
                          </button>
                          <span>
                            {page * pageSize + 1}–
                            {Math.min(rows.length, (page + 1) * pageSize)} /{" "}
                            {rows.length}행
                          </span>
                          <button
                            disabled={(page + 1) * pageSize >= rows.length}
                            onClick={() => movePage(page + 1)}
                          >
                            다음
                          </button>
                        </div>
                      )}
                      <div className="sources" key={page}>
                        {rows.length === 0 && (
                          <p>
                            읽을 수 있는 본문이 없습니다. 표 머리글 또는 OCR을
                            확인하세요.
                          </p>
                        )}
                        {(records.length <= 1000 || expanded.has(d.name)) &&
                          rows
                            .slice(page * pageSize, (page + 1) * pageSize)
                            .map((i) => (
                              <label key={i}>
                                <input
                                  type="checkbox"
                                  disabled={!!busy || !!handoff}
                                  checked={chosen.has(i)}
                                  onChange={(e) =>
                                    select(
                                      e.target.checked
                                        ? [...selected, i].sort((a, b) => a - b)
                                        : selected.filter((n) => n !== i),
                                    )
                                  }
                                />
                                <small>{records[i].location}</small>
                                {snippets[i]}
                              </label>
                            ))}
                      </div>
                    </details>
                    {practice ? (
                      <a
                        className="docAction"
                        title={d.name + " 다운로드"}
                        download={d.name}
                        href={
                          "data:text/plain;charset=utf-8," +
                          encodeURIComponent(examples[index].text)
                        }
                      >
                        <Download />
                      </a>
                    ) : (
                      <button
                        className="docAction"
                        disabled={!!busy || !!handoff}
                        title={d.name + " 삭제"}
                        onClick={() =>
                          load(
                            [],
                            false,
                            docs.filter((v) => v !== d),
                          )
                        }
                      >
                        <X />
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="fileTools">
                <button
                  disabled={!!busy || !!handoff}
                  onClick={() => select(selected.length ? [] : available)}
                >
                  {selected.length ? "선택 해제" : "전체 선택"}
                </button>
                {!practice && (
                  <button disabled={!!busy || !!handoff} onClick={pick}>
                    <Plus />
                    파일 추가
                  </button>
                )}
                {!practice && (
                  <button disabled={!!busy || !!handoff} onClick={pickFolder}>
                    <FolderOpen />
                    폴더 추가
                  </button>
                )}
                <span className="grow" />
                <b>
                  {docs.length}개 파일 · {selected.length}행 선택
                </b>
              </div>
            </div>
            <div className="designBox">
              <h2>
                <Sparkles />
                온톨로지 생성
              </h2>
              <p>
                AI 초안을 원문과 대조하고 순환 상속과 속성 충돌을 검사합니다.
              </p>
              <p className="notice">
                {practice ? (
                  "선택한 연습 자료만 분석합니다. AI 사용량이 차감될 수 있습니다."
                ) : session.conversation ? (
                  <>
                    선택한 {selected.length}행의 본문과 파일명, 위치를 현재
                    대화에서 분석합니다. 별도 CLI 로그인은 필요하지 않습니다.
                  </>
                ) : (
                  <>
                    새 분석이 필요하면 선택한 {selected.length}행의 본문이 Codex
                    CLI로 전송되며 사용량이 차감될 수 있습니다.
                  </>
                )}{" "}
                {multiRequest &&
                  !session.conversation &&
                  "선택한 내용을 여러 번에 나눠 분석합니다. 처리 시간과 사용량이 늘어날 수 있습니다. "}
                {!practice && "민감한 내용은 선택을 해제하세요."}
              </p>
              {reuseOption}
              <div className="bar">
                <button
                  className="primary"
                  disabled={!!busy || !!handoff || !selected.length}
                  onClick={() =>
                    practice && java
                      ? startPractice(selected)
                      : design(session.conversation ? "assistant" : "codex")
                  }
                >
                  <Sparkles />
                  {failed ? "AI로 다시 생성" : "AI로 온톨로지 생성"}
                </button>
                {java && !practice && !session.conversation && !failed && (
                  <button
                    disabled={!!busy || !selected.length}
                    onClick={() => design("assistant")}
                  >
                    현재 대화에서 생성
                  </button>
                )}
                {practice && (
                  <button
                    className="answer"
                    disabled={
                      !!busy ||
                      !!handoff ||
                      selected.length !== available.length
                    }
                    onClick={() => design("reference")}
                  >
                    <BookOpen />
                    미리 만든 예시 답안 보기
                  </button>
                )}
              </div>
            </div>
          </>
        )}
        {running && <RunProgress timing={timing} />}
        {busy && (
          <p role="status" className="generating">
            <LoaderCircle />
            {busy}…
          </p>
        )}
        {(error || session.error) && (
          <p role="alert">{error || session.error}</p>
        )}
        {java && !practice && !session.conversation && failed && (
          <button
            className="outline"
            disabled={!!busy || !selected.length}
            onClick={() => design("assistant")}
          >
            현재 대화에서 이어가기
          </button>
        )}
        <small id="waiting" role="status" />
      </div>
    </div>
  );
}
