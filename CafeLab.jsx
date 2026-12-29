import React, { useState, useEffect } from "react";
import {
  ShieldCheck,
  Crown,
  Route,
  ArrowRight,
  Download,
  LoaderCircle,
} from "lucide-react";
function file(text, name, label) {
  return (
    <a
      download={name + ".ttl"}
      href={"data:text/turtle;charset=utf-8," + encodeURIComponent(text)}
    >
      <Download />
      {label}
    </a>
  );
}
const won = (n) => BigInt(n).toLocaleString("ko-KR") + "원";
function VipPanel({ vip, error, label, toNode, showPayment }) {
  const [month, pickMonth] = useState(vip?.months[0].month);
  const [selected, pick] = useState(null);
  if (!vip)
    return (
      <div className="labSection">
        <h3>월별 VIP 판정을 보류했습니다</h3>
        <p role="alert">{error}</p>
        <p>
          회원의 하위 유형인 VIP고객과 정수 속성 월구매액이 필요합니다. 이전
          카페 예시는 새 Practice에서 다시 시작하세요.
        </p>
      </div>
    );
  const period = vip.months.find((m) => m.month === month);
  const rows = period.customers;
  const chosen =
    rows.find((r) => r.id === selected) ||
    rows.find((r) => Number(r.total) === vip.threshold) ||
    rows[0];
  const gap = BigInt(vip.threshold) - BigInt(chosen.total);
  const [year, mm] = month.split("-");
  return (
    <div className="labSection vipLab">
      <div className="labHeadline">
        <Crown />
        <h3>
          월별 VIP고객 판정 <small>SWRL</small>
        </h3>
        <div className="grow" />
        <select
          aria-label="VIP 판정 월"
          value={month}
          onChange={(e) => {
            pickMonth(e.target.value);
            pick(chosen.id);
          }}
        >
          {vip.months.map((m) => (
            <option key={m.month} value={m.month}>
              {m.month.slice(0, 4)}년 {Number(m.month.slice(5))}월
            </option>
          ))}
        </select>
      </div>
      <p>
        한 달 동안 <b>{won(vip.threshold)} 이상</b> 결제한 회원을 그 달의{" "}
        <b>VIP고객</b>으로 분류합니다. 다음 달에는 0원부터 다시 셉니다.
      </p>
      <div className="vipGrid">
        <div className="vipList">
          <div>
            <b>구매 회원 {rows.length}명</b>
            <b>VIP {rows.filter((r) => r.vip).length}명</b>
          </div>
          {rows.map((r) => (
            <button
              key={r.id}
              aria-pressed={chosen.id === r.id}
              onClick={() => pick(r.id)}
            >
              <span>{label(r.id)}</span>
              <span className="vipAmount">{won(r.total)}</span>
              <span className={r.vip ? "vipBadge" : "vipBelow"}>
                {r.vip ? "VIP" : "미달"}
              </span>
            </button>
          ))}
        </div>
        <div className="vipReason">
          <div className="vipTitle">
            <button title="KG에서 회원 보기" onClick={() => toNode(chosen.id)}>
              {label(chosen.id)} <ArrowRight />
            </button>
            <b>
              {Number(mm)}월 {chosen.vip ? "VIP고객" : "기준 미달"}
            </b>
          </div>
          <p>
            {chosen.receipts.length}건의 결제를 합산했습니다. 금액을 누르면
            KG에서 확인할 수 있습니다.
          </p>
          {chosen.receipts.map((r) => (
            <button
              className="vipReceipt"
              key={r.payment}
              onClick={() => showPayment(r.payment)}
            >
              <span>{r.date.slice(5).replace("-", "/")}</span>
              {label(r.order)}
              <b>{won(r.amount)}</b>
            </button>
          ))}
          <div className="vipTotal">
            <span>월 구매액</span>
            <b>{won(chosen.total)}</b>
          </div>
          <div className="vipBar">
            <i
              style={{
                width:
                  Math.min(
                    100,
                    Math.max(0, (Number(chosen.total) * 100) / vip.threshold),
                  ) + "%",
              }}
            />
          </div>
          <p className="vipConclusion">
            {gap === 0n
              ? "기준 금액과 같아 VIP에 포함됩니다."
              : gap > 0n
                ? "기준까지 " + won(gap) + " 남았습니다."
                : "기준보다 " + won(-gap) + " 더 결제했습니다."}
          </p>
        </div>
      </div>
      <details>
        <summary>VIP 판정 규칙과 계산 방법</summary>
        <p>
          ① 한국 시간의 주문시각으로 달을 구분하고 회원별 결제금액을 먼저
          더합니다. 주문에 메뉴가 여러 개 있어도 각 결제는 한 번만 셉니다.
        </p>
        <p>
          ② SWRL이 월구매액을 비교해 회원의 하위 클래스인 VIP고객으로
          분류합니다. ?c는 회원 한 명, ?amount는 그 달의 구매액입니다.
        </p>
        <code>{vip.rule}</code>
        <p>
          집계와 판정은 {year}년 {Number(mm)}월 전용입니다. 여러 달의 결과를
          같은 그래프에 합치면 월 구분이 사라집니다.
        </p>
      </details>
      <div className="labFiles">
        {file(vip.swrl, "cafe-vip-rule", "VIP 규칙")}
        {file(period.input, "cafe-" + month + "-totals", "월별 합계")}
        {file(period.inferred, "cafe-" + month + "-vip", "VIP 판정 결과")}
      </div>
    </div>
  );
}

export function CafeLab({ kg, facts, run, visit }) {
  const [trial, simulate] = useState(false),
    [data, show] = useState(null),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0);
  const nodes = new Map(kg.nodes.map((n, i) => [n.id, { ...n, index: i }]));
  const orders = kg.nodes.filter((n) => /^order\d+$/.test(n.id));
  const [id, select] = useState(orders[0].id);
  const label = (id) => nodes.get(id)?.label || id;
  const toNode = (id) => visit("nodes:" + nodes.get(id).index);
  const qty = kg.values.findIndex((v) => v.property === "수량");
  useEffect(() => {
    let live = true;
    const c = new AbortController();
    show(null);
    fail("");
    const input = trial
      ? {
          ...kg,
          values: kg.values.map((v, i) =>
            i === qty ? { ...v, value: "0" } : v,
          ),
        }
      : kg;
    run(
      "cafe",
      { facts: facts.map((f) => ({ ...f, selected: true })), kg: input },
      c.signal,
    )
      .then((d) => {
        if (live) show(d);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
      c.abort();
    };
  }, [kg, facts, trial, attempt]);
  if (error)
    return (
      <div className="mapEmpty">
        <b>카페 규칙을 적용할 수 없습니다</b>
        <p role="alert">{error}</p>
        <button className="outline" onClick={() => retry(attempt + 1)}>
          다시 실행
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="mapEmpty" role="status">
        <LoaderCircle className="turn" />
        주문과 메뉴를 검증하고 있습니다…
      </div>
    );
  const inferred = data.inferred.filter((v) => v.source === id);
  const count = (type) => kg.nodes.filter((n) => type.includes(n.type)).length;
  return (
    <div className="cafeLab">
      <div className="labTitle">
        <div>
          <h2>카페 주문 검증과 추론</h2>
          <p>
            주문 {orders.length}건　·　메뉴 {count(["음료", "디저트", "메뉴"])}
            종　·　매장 {count(["매장"])}곳
          </p>
        </div>
        <button
          className="outline"
          disabled={qty < 0}
          onClick={() => simulate(!trial)}
        >
          {trial ? "원래 데이터로 검사" : "수량 0으로 시험"}
        </button>
      </div>
      {trial && (
        <p className="simulation">
          시험 중 · {label(kg.values[qty].source)}의 수량만 0으로 바꾼
          복사본입니다. 원본은 유지됩니다.
        </p>
      )}
      <VipPanel
        vip={data.vip}
        error={data.vipError}
        label={label}
        toNode={toNode}
        showPayment={(id) => {
          const k = kg.values.findIndex(
            (v) => v.source === id && v.property === "결제금액",
          );
          if (k >= 0) visit("values:" + k);
          else toNode(id);
        }}
      />
      <div className="labSection">
        <div className="labHeadline">
          <ShieldCheck />
          <h3>
            주문 데이터 검사 <small>SHACL</small>
          </h3>
          <div className="grow" />
          <b className={data.conforms ? "pass" : "warn"}>
            {data.checked}개 검사 ·{" "}
            {data.conforms ? "모두 통과" : data.violations.length + "건 위반"}
          </b>
        </div>
        <p>
          주문마다 항목이 있고, 각 항목에 메뉴 하나와 1 이상의 정수 수량이
          있는지 확인합니다. 메뉴 가격은 0원 이상이어야 합니다.
        </p>
        {data.violations.map((v, i) => (
          <div key={i} className="violation">
            <b>
              {label(v.id)} · {v.property} {v.value}
            </b>{" "}
            {v.message}
            <button
              onClick={() => {
                const k = kg.values.findIndex(
                  (a) => a.source === v.id && a.property === v.property,
                );
                k >= 0 ? visit("values:" + k) : toNode(v.id);
              }}
            >
              {trial ? "원본 보기" : "KG에서 확인"}
              <ArrowRight />
            </button>
          </div>
        ))}
        <div className="labFiles">
          {file(data.shapes, "cafe-shapes", "검사 규칙")}
          {file(
            data.report,
            trial ? "cafe-trial-report" : "cafe-report",
            "검사 보고서",
          )}
        </div>
      </div>
      <div className="labSection infer">
        <div className="labHeadline">
          <Route />
          <h3>
            주문과 메뉴를 바로 연결하기 <small>선택 예제 · SWRL</small>
          </h3>
          <div className="grow" />
          <b className="pass">새 관계 {data.inferred.length}건</b>
        </div>
        <p>
          <b>{label(id)}</b>의 주문항목을 따라가면{" "}
          {inferred.map((v) => label(v.target)).join(", ") || "해당 메뉴"}를
          찾을 수 있습니다. 아래의 ‘주문메뉴’는 같은 경로를 한 번에 보여 주는
          선택 관계입니다. 수량은 주문항목에 남고 VIP 판정에는 이 관계가
          필요하지 않습니다.
        </p>
        <div className="paths">
          <select
            aria-label="추론할 주문"
            value={id}
            onChange={(e) => select(e.target.value)}
          >
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <div>
            {inferred.map((v) => (
              <div className="pathLine" key={v.target}>
                <span>포함 →</span>
                {v.via.map((i) => (
                  <button key={i} onClick={() => toNode(i)}>
                    {label(i)}
                  </button>
                ))}
                <span>참조 →</span>
                <button onClick={() => toNode(v.target)}>
                  {label(v.target)}
                </button>
              </div>
            ))}
            {!inferred.length && <p>이 주문에서 추론한 메뉴가 없습니다.</p>}
          </div>
        </div>
        <div className="inferredLine">
          <button onClick={() => toNode(id)}>{label(id)}</button>
          <span>주문메뉴 →</span>
          {inferred.map((v) => (
            <button key={v.target} onClick={() => toNode(v.target)}>
              {label(v.target)}
            </button>
          ))}
        </div>
        <details>
          <summary>주문메뉴 규칙과 기호 설명</summary>
          <p>
            ?o는 주문, ?i는 주문항목, ?m은 메뉴입니다. ∧는 모든 조건을 만족해야
            함을, →는 새로 알아낸 사실을 뜻합니다.
          </p>
          <code>{data.rule}</code>
          <p>
            주문메뉴(?o, ?m)는 두 개체를 잇는 객체 속성입니다. 연습용 규칙
            파일에 주문에서 메뉴로 가는 관계로 선언하며 원래 모델에는 추가하지
            않습니다.
          </p>
        </details>
        <div className="labFiles">
          {file(data.swrl, "cafe-rule", "추론 규칙")}
          {file(data.inferredTtl, "cafe-inferred", "추론 결과")}
        </div>
      </div>
    </div>
  );
}
