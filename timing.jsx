import React, { useEffect, useState } from "react";
import { Timer } from "lucide-react";

const labels = {
  preparing: "입력 준비",
  waiting: "대화 연결 대기",
  analysis: "AI 결과 대기",
  validation: "Java 검증",
  graph: "그래프 자료 준비",
  failed: "재시도 대기",
};
function duration(ms) {
  if (ms < 1000) return ms + "ms";
  return (
    (ms >= 60000 ? Math.floor(ms / 60000) + "분 " : "") +
    ((ms % 60000) / 1000).toFixed(1) +
    "초"
  );
}

export function useTiming(active, initial) {
  const [timing, set] = useState(initial);
  useEffect(() => {
    if (!active) {
      set(null);
      return;
    }
    let stopped = false,
      timer;
    async function poll() {
      try {
        const r = await fetch("/api/timing");
        if (r.ok) {
          const state = await r.json();
          if (!stopped && state.id) set(state);
        }
      } catch {
        /* The session poll reports connection errors. */
      }
      if (!stopped) timer = setTimeout(poll, 750);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active]);
  return timing;
}

export function RunProgress({ timing, now = Date.now() }) {
  if (!timing) return null;
  const { mode, stage, since, started, durations } = timing;
  const finished = stage === "done";
  const elapsed = Math.max(0, now - since);
  const reason =
    stage === "failed"
      ? "처리가 중단됐습니다. 대화에서 오류와 근거 행을 확인한 뒤 다시 시도하세요."
      : stage === "waiting" && elapsed >= 10000
        ? "아직 대화에서 요청을 받지 않았습니다. 패널을 연 대화에 ‘진행 중인 요청을 받아 줘’라고 입력하세요."
        : stage === "analysis" && elapsed >= 60000
          ? "아직 분석 결과가 도착하지 않았습니다. 대화에서 승인 요청이나 작업 중단 여부를 확인하세요."
          : (stage === "validation" || stage === "graph") && elapsed >= 30000
            ? "Java에서 처리 중입니다. 작업이 끝나기 전에 같은 요청을 다시 보내면 중복 실행될 수 있습니다."
            : "";
  return (
    <div className="runTimes">
      <div>
        <b>
          {mode === "test"
            ? "기능 테스트 · 예시 답안"
            : mode === "reuse"
              ? "이전 AI 초안 재사용"
              : "AI 분석"}
        </b>
        <b>총 {duration(Math.max(0, (finished ? since : now) - started))}</b>
      </div>
      {Object.entries(labels).map(([key, label]) => {
        const current = key === stage;
        if (!current && durations[key] === undefined) return null;
        return (
          <div key={key} className={current ? "currentTime" : ""}>
            <span>
              {label}
              {current && " 중"}
            </span>
            <span>
              {duration((durations[key] || 0) + (current ? elapsed : 0))}
            </span>
          </div>
        );
      })}
      <p>
        {mode !== "ai"
          ? "AI를 호출하지 않고 Java로 원문과 모델을 검증합니다."
          : durations.analysis !== undefined || stage === "analysis"
            ? "AI 결과 대기는 요청 수신부터 Java 검증 시작까지입니다. 대화의 도구 실행과 승인 대기도 포함합니다."
            : finished
              ? "요청 수신 시각이 없어 AI 처리 구간이 대화 연결 대기에 포함됐습니다."
              : "대화가 요청을 받으면 AI 결과 대기 시간이 기록됩니다."}
      </p>
      {reason && (
        <p role="status" className="timeHint">
          {reason}
        </p>
      )}
    </div>
  );
}

export function TimingReport({ timing }) {
  const [open, toggle] = useState(false);
  if (!timing) return null;
  return (
    <div
      className="timeReport"
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
    >
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        <Timer />
        처리 시간
      </button>
      {open && <RunProgress timing={timing} />}
    </div>
  );
}
