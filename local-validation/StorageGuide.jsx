import React from "react";
import { Columns2, Network, HardDrive } from "lucide-react";
import { Parser, Store } from "n3";

const type = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const owl = "http://www.w3.org/2002/07/owl#";
export function describe(text) {
  const graph = new Store(new Parser().parse(text));
  const count = (kind) => graph.countQuads(null, type, owl + kind, null);
  return {
    classes: count("Class"),
    properties: count("ObjectProperty") + count("DatatypeProperty"),
    individuals: count("NamedIndividual"),
    total: graph.size,
  };
}

const facts = [
  [
    "온톨로지",
    "주문",
    "rdf:type",
    "owl:Class",
    "주문은 개체를 분류하는 클래스입니다.",
  ],
  [
    "온톨로지",
    "포함",
    "rdfs:domain",
    "주문",
    "포함 관계의 주어를 주문으로 추론합니다.",
  ],
  [
    "온톨로지",
    "포함",
    "rdfs:range",
    "주문항목",
    "포함 관계의 목적어를 주문항목으로 추론합니다.",
  ],
  [
    "KG",
    "주문 1042",
    "rdf:type",
    "주문",
    "1042번 거래가 주문 클래스에 속합니다.",
  ],
  [
    "KG",
    "주문 1042",
    "포함",
    "항목 1",
    "이 주문을 첫 번째 주문항목과 연결합니다.",
  ],
  [
    "KG",
    "항목 1",
    "참조",
    "아메리카노",
    "항목이 어느 메뉴를 가리키는지 기록합니다.",
  ],
  [
    "KG",
    "항목 1",
    "수량",
    '"2"^^xsd:integer',
    "두 잔이라는 값은 이 항목에만 붙습니다.",
  ],
];

function Comparison() {
  return (
    <section className="labSection">
      <div className="labHeadline">
        <Columns2 aria-hidden="true" />
        <h3>RDB와 RDF 저장 방식 비교</h3>
      </div>
      <p>
        카페 예제의 주문 1042에는 아메리카노 두 잔과 치즈케이크 한 조각이
        있습니다. 첫 번째 항목을 두 방식으로 표현해 봅시다.
      </p>
      <div className="storageCompare">
        <div>
          <strong>관계형 데이터베이스 · RDB</strong>
          <p>주문과 메뉴의 키를 맞춰 세 표를 조인합니다.</p>
          <table>
            <caption>주문</caption>
            <thead>
              <tr>
                <th>주문 ID</th>
                <th>주문번호</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <b>order1</b>
                </td>
                <td>1042</td>
              </tr>
            </tbody>
          </table>
          <table>
            <caption>주문항목</caption>
            <thead>
              <tr>
                <th>항목 ID</th>
                <th>주문 ID</th>
                <th>메뉴 ID</th>
                <th>수량</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>line1</td>
                <td>
                  <b>order1</b>
                </td>
                <td>
                  <em>drink1</em>
                </td>
                <td>2</td>
              </tr>
            </tbody>
          </table>
          <table>
            <caption>메뉴</caption>
            <thead>
              <tr>
                <th>메뉴 ID</th>
                <th>메뉴명</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <em>drink1</em>
                </td>
                <td>아메리카노</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <strong>그래프 데이터 모델 · RDF</strong>
          <p>주문에서 항목을 찾아 메뉴와 수량을 읽습니다.</p>
          <div className="storagePath">
            <b>주문 1042</b>
            <span>↓ 포함</span>
            <b>항목 1</b>
            <div className="storageBranches">
              <div>
                <span>↓ 참조</span>
                <b>아메리카노</b>
              </div>
              <div>
                <span>↓ 수량</span>
                <b>
                  2 <small>정수</small>
                </b>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p>
        왼쪽은 같은 데이터를 표로 설계한 예시입니다. 오른쪽의 화살표 하나가
        주어·술어·목적어로 이루어진 문장 하나, 즉 <b>트리플</b>입니다. 같은
        메뉴라도 주문마다 수량이 달라 두 방식 모두 주문항목에 수량을 기록합니다.
      </p>
    </section>
  );
}

export function StorageGuide({ graph, hasKG, counts }) {
  return (
    <div className="storageGuide" aria-label="온톨로지와 KG 저장 구조">
      <Comparison />
      <section className="labSection">
        <div className="labHeadline">
          <Network aria-hidden="true" />
          <h3>온톨로지와 KG의 저장 구조</h3>
        </div>
        <p>
          온톨로지는 대상의 종류와 관계를 정의합니다. 지식 그래프(KG)는 그
          정의를 사용해 개별 거래를 기록합니다. Studio는 선택한 정의와 기록을
          모두 트리플로 표현해 하나의 명명 그래프에 담습니다.
        </p>
        <div className="storageFlow" aria-label="현재 선택한 모델의 미리보기">
          <div>
            <strong>온톨로지</strong>클래스 {counts.classes}개<br />
            객체·데이터 속성 {counts.properties}개
          </div>
          <b>+</b>
          <div>
            <strong>지식 그래프</strong>명명된 개체 {counts.individuals}개
          </div>
          <b>→</b>
          <div>
            <strong>명명 그래프 하나</strong>
            <code>{graph || "그래프 이름 필요"}</code>
            트리플 {counts.total.toLocaleString("ko-KR")}개
          </div>
        </div>
        <p>
          위 수치는 현재 선택한 모델의 미리보기입니다. 명시적으로 선언된
          클래스·속성·개체를 세었습니다. 유형, 이름, 설명, 근거도 각각 문장이
          되므로 트리플 수는 이 세 수의 합과 다릅니다.
        </p>
        {hasKG && !counts.individuals && (
          <p className="storageTip">
            지금은 온톨로지만 선택했습니다. 위의 <b>가상 주문 KG 포함</b>을 켜고
            개체 수와 트리플 수가 어떻게 바뀌는지 비교하세요.
          </p>
        )}
        <table className="storageFacts">
          <caption>
            카페 예제의 트리플 일부 · 긴 식별자(IRI)는 이름으로 줄여
            표시했습니다.
          </caption>
          <thead>
            <tr>
              {[
                "구분",
                "주어 · 무엇이",
                "술어 · 어떤 관계로",
                "목적어 · 무엇과",
                "의미",
              ].map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {facts.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          첫 행의 주어와 네 번째 행의 목적어는 같은 <b>주문</b> 클래스의
          IRI입니다. 이 공통 식별자로 정의와 기록이 연결됩니다.
        </p>
      </section>
      <section className="labSection">
        <div className="labHeadline">
          <HardDrive aria-hidden="true" />
          <h3>디스크에는 무엇이 남을까요?</h3>
        </div>
        <p>
          Studio 설치본에는 데이터를 디스크에 기록하는 <b>TDB2</b>와 SPARQL
          질의에 응답하는 <b>Fuseki</b> 서버가 들어 있습니다. 둘 다 따로 설치할
          필요가 없습니다.
        </p>
        <ol className="storageSteps">
          <li>
            <b>적재</b> 조회나 검증에 사용할 모델 사본을 임시 TDB2 데이터셋에
            넣습니다. 데이터셋에는 기본 그래프 하나와 여러 명명 그래프를 둘 수
            있습니다. 여기서는 선택한 모델 전체에 그래프 이름 하나를 부여합니다.
          </li>
          <li>
            <b>색인</b> 그래프 이름과 주어·술어·목적어를 합친 네 항목을 쿼드라고
            부릅니다. TDB2는 RDF 용어를 내부 ID로 표현해 여러 순서로 색인합니다.
            같은 그래프에서 동일한 트리플은 한 번만 저장됩니다.
          </li>
          <li>
            <b>조회</b> 로컬 Fuseki가 <code>/check/query</code>에서 질의를
            처리합니다. 그래프 이름은 접속 주소로 쓰지 않습니다. 데이터 조회는
            SELECT로 행을 가져오고 검증은 ASK로 조건이 참인지 확인합니다.{" "}
            {hasKG &&
              counts.individuals > 0 &&
              "카페 예제는 ‘데이터 조회’에서 ‘주문 1042’를 검색해 보세요."}
          </li>
          <li>
            <b>종료와 보관</b> 요청이 끝나면 서버와 임시 DB를 정리합니다.{" "}
            <b>검증본 생성</b>을 누르면 통과한 모델은{" "}
            <code>releases/…/model.ttl</code>에, 그래프 이름은{" "}
            <code>manifest.json</code>에 남습니다. 규칙과 검사 결과도 함께
            저장됩니다. 운영 서버로 전송되지 않습니다.
          </li>
        </ol>
      </section>
    </div>
  );
}
