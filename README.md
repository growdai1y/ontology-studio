# Ontology Studio 1.4.0

산출물을 업로드하면 현재 Codex 대화에서 온톨로지를 생성합니다. **온톨로지**에서는 개념과 규칙을, **지식 그래프 (KG)**에서는 개별 기록과 값을 한눈에 볼 수 있습니다. 상자나 화살표를 눌러 근거를 확인하고 AI 초안을 수정하세요.

**Practice**에서 **Codex로 연습 시작**을 누르면 내장 카페 문서 3개를 분석한 뒤 그래프가 열립니다. 프롬프트를 복사할 필요가 없습니다.

**프로젝트 KG**에서 대용량 데이터를 연결하고 전체 구조와 개별 기록을 오가며 수정할 수 있습니다. 가상 카페 주문 12만 건으로 [성능을 확인했습니다](#대용량-프로젝트-kg).

**1.4.0**에서 [카페 VIP 판정](#카페-vip-판정)을 실행해 월별 결제 내역과 판정 근거를 확인하세요.

## 설치 프롬프트

Codex Desktop에서 **설치할 프로젝트의 로컬 대화**를 열고 아래 블록 전체를 복사해 보내세요. ZIP 다운로드부터 설치와 패널 확인까지 한 번에 요청할 수 있습니다.

```text
지금 열려 있는 로컬 프로젝트에 월별 VIP 판정과 대용량 프로젝트 KG를 지원하는 Ontology Studio 1.4.0을 설치하거나 업데이트하고, 새 패널이 열리는 것까지 확인해 줘. 아래 단계를 직접 실행해 줘.

1. 현재 프로젝트 루트의 절대 경로를 기록하고 별도 임시 폴더에 아래 ZIP을 다운로드해. 저장소 루트의 구버전 설치 스크립트는 사용하지 마.
https://raw.githubusercontent.com/growdai1y/ontology-sw-bm/4d6c0bc7ed036cb9d278904329bad0ded40b0ca6/distributions/Ontology-Studio-1.4.0.zip

2. 압축을 풀기 전에 ZIP의 SHA-256이 아래 값과 일치하는지 확인해. 다르면 실행을 중단하고 알려 줘.
b94f5f31fa45855363e481f759f3a2ebc13c1c4e1c9ece06dde0f5a613abbdb5

3. 임시 폴더에 압축을 풀고 Ontology-Studio-1.4.0 폴더의 설치 스크립트를 검토해. 그 폴더에서 운영체제에 맞는 명령 하나를 실행해. <프로젝트 절대경로>는 1단계에서 기록한 실제 값으로 바꿔.
Windows PowerShell에서는 다음 명령을 실행해.
& ".\scripts\install.ps1" -Project "<프로젝트 절대경로>"
macOS와 Linux에서는 다음 명령을 실행해.
bash "./scripts/install.sh" "<프로젝트 절대경로>"
Java 21이 없으면 설치 스크립트가 프로젝트 전용 런타임을 설치하도록 해. 기존 버전이 실행 중이면 저장하지 않은 작업을 확인하고, 검증된 원본 설치만 업데이트해. 기존 $ontology, 사용자 수정 파일, 검토 결과는 보존하고 충돌 시 강제로 덮어쓰지 마.

4. 해시 검사와 예제 분석이 성공했는지 확인해. 대상 프로젝트의 .agents/skills/ontology-studio/에서 SKILL.md와 ontology.jar를 확인해. 프로젝트 전용 runtime/bin/java(Windows는 java.exe)가 있으면 그걸, 없으면 시스템 Java 21을 사용해 설치한 JAR의 --version이 1.4.0인지 검증해.

5. 대상 프로젝트의 .agents/skills/ontology-studio/SKILL.md를 읽고 $ontology-studio를 실행해. --conversation 모드로 새 서버를 시작하고 Codex Desktop 오른쪽 패널에 열어 줘. 패널을 여는 즉시 같은 설치본으로 listen --port <실제 서버 포트>를 실행해. 요청을 받으면 이 대화에서 선택한 문서로 초안을 설계하고 complete를 실행해. Practice에서는 프롬프트 복사를 요구하거나 같은 요청을 두 번 실행하지 마. ‘Codex로 연습 시작’과 ‘내 산출물 업로드’가 보이는지 확인하고 생성과 저장 버튼은 내가 누르게 해 줘.

이번에 만든 임시 설치 폴더만 정리하고 설치 경로, 버전, 패널 확인 결과를 한국어로 알려 줘. 실패한 단계가 있으면 원인과 함께 구분해 줘.
```

## 설치 후 사용

- **Codex Desktop**에서 같은 프로젝트의 로컬 대화에 `$ontology-studio`를 입력하세요. Claude Desktop의 Code 모드에서는 `/ontology-studio`를 사용합니다.
- **Practice**는 실행 중인 Codex 대화가 요청을 받으면 그 대화에서 설계합니다. 대기가 끝났으면 연습 자료에 한해 로컬 Codex CLI로 자동 연결하며 사용량이 차감될 수 있습니다. 연결할 수 없으면 다시 시도하거나 **미리 만든 예시 답안 보기**를 선택하세요. 파일을 살펴보거나 일부만 분석하려면 **파일 먼저 보기**로 들어가세요.
- **내 산출물 업로드**에서 전송할 행을 선택한 후 **Codex로 온톨로지 생성**을 누르세요. 사용자 문서는 로컬 CLI로 자동 전환하지 않습니다. 업로드 후 대화 대기가 종료되었다면 **요청 복사**로 같은 대화에 전달할 수 있습니다. Claude Desktop의 기본 생성은 로그인된 Codex CLI를 사용합니다.

[1.4.0 설치 ZIP 직접 다운로드](https://raw.githubusercontent.com/growdai1y/ontology-sw-bm/4d6c0bc7ed036cb9d278904329bad0ded40b0ca6/distributions/Ontology-Studio-1.4.0.zip) · 압축을 푼 폴더의 `START-HERE.md`에 상세 사용법이 있습니다.

## 그래프로 검토하기

1. **온톨로지**는 시작점과 하위 두 단계부터 보여 줍니다. **주문항목**의 ＋를 누르면 메뉴가, **메뉴**의 ＋를 누르면 음료와 디저트가 나타납니다. −로 접고, 검색하거나 시작점을 바꾸거나 **전체 보기**로 모든 노드와 연결을 확인하세요. 연결이 많은 가지는 12개씩 더 열 수 있습니다.
2. **지식 그래프 (KG)**에서 성수점 주문 1042와 연남점 주문 1044를 비교해 보세요. 연습 모델과 용어가 맞으면 가상 매장 3곳, 메뉴 16종, 주문 17건이 표시됩니다. 사용자 문서에서는 근거가 있는 개별 기록만 표시합니다.
3. **검증·추론**에서 월별 VIP고객을 확인하세요. 금액을 누르면 KG의 해당 결제로 이동합니다. SHACL은 주문과 주문항목, 메뉴를 검사합니다. **수량 0으로 시험**은 복사본에서만 실행합니다.
4. **검토표**에서 저장 범위를 정하세요. 화면에서 접은 노드도 선택 상태는 유지됩니다. KG는 별도로 선택하며 KG를 수정하면 함께 선택됩니다. 다시 편집하려면 검토 폴더 전체를 보관하세요.

## 카페 VIP 판정

새 Practice에서 **온톨로지**를 열면 **회원** 아래에 **VIP고객**이 있고 회원에는 **월구매액**이라는 정수 속성이 있습니다. **검증·추론**에서 2026년 5월을 선택하세요.

| 회원 | 월 구매액 | 결과 |
| --- | ---: | --- |
| 한나래 | 101,400원 | VIP |
| 김하늘 | 100,000원 | VIP |
| 김세진 | 99,900원 | 100원 미달 |

김하늘의 주문 3건은 14,000원, 8,300원, 77,700원입니다. 마지막 금액을 1원 줄이면 99,999원이 되어 VIP 대상에서 빠집니다. 6월로 바꾸면 김하늘의 합계는 4,000원입니다.

```text
회원(?c) ∧ 월구매액(?c, ?amount) ∧ swrlb:greaterThanOrEqual(?amount, 100000) → VIP고객(?c)
```

한국 시간의 주문시각으로 달을 나누고 회원별로 각 결제금액을 한 번씩 합산한 뒤 SWRL 비교 규칙을 적용합니다. 규칙, 월별 합계와 결과를 각각 Turtle로 받을 수 있습니다. 규칙 파일은 설치 ZIP의 `examples/vip/vip-rule.ttl`에도 있습니다. 판정은 해당 월에만 유효하며 원본 회원의 유형을 바꾸지 않습니다. 이전 연습 모델을 쓰고 있다면 새 Practice를 열어 주세요.

**주문메뉴**는 주문에서 주문항목을 거쳐 메뉴를 찾는 경로를 한 번에 보여 주는 선택 관계입니다. 별도 예제의 SWRL 파일에 객체 속성으로 선언합니다. VIP 판정과는 독립적입니다.

## 대용량 프로젝트 KG

1. 산출물을 업로드해 AI 온톨로지를 만듭니다. **프로젝트 KG → KG 파일 선택**에서 같은 용어와 관계를 사용하는 JSON 또는 JSON.gz를 연결하세요. 파일 형식은 설치 ZIP의 `examples/practice/cafe-kg.json`에서 확인할 수 있습니다.
2. **전체 구조**를 열면 유형별 개체 수와 관계 수를 볼 수 있습니다. 유형을 누르거나 개체 이름의 앞부분 또는 정확한 ID로 검색하세요. ＋와 −로 가지를 여닫고 **여기서 탐색**으로 시작점을 옮기세요. **다음 연결**로 많은 기록을 나눠 볼 수 있습니다.
3. 개체 이름, 연결 대상, 속성값을 선택해 **변경 저장**을 누릅니다. **전체 TTL 저장**은 연결한 모델과 모든 프로젝트 기록을 검토 폴더에 내보냅니다. 다시 편집하려면 `project-kg.sqlite`를 포함한 폴더 전체를 보관하세요.

검토 폴더 하나에 파일 하나를 연결합니다. 압축 해제 후 최대 8 GiB까지 읽으며 실제 처리량은 디스크 여유와 모델 구조에 따라 달라집니다. 프로젝트 KG는 연결 당시의 AI 원안 또는 `--model`로 연 저장 모델을 기준으로 합니다. 이후 초안 수정과 연습용 SHACL·SWRL은 자동 적용되지 않습니다. 한 번의 Codex CLI 문서 분석 한도는 300행·5만 자입니다. 초안에 포함해 한 번에 편집하는 소형 KG는 배열별 1,000개까지입니다. 프로젝트 KG에는 이 개수 제한이 없습니다.

### 가상 주문 12만 건으로 측정한 결과

1.3.0에서 개체 **501,200개**, 관계 **840,000개**, 속성값 **601,200개**를 적재했습니다. Linux, CPU 할당량 4코어, Java 21, 힙 상한 384 MiB, 로컬 단일 사용자 환경입니다. 최초 적재 19.71초, 적재 중 최대 RSS 350.4 MiB, 전체 TTL 저장 10.13초를 기록했습니다. 서버 재시작 뒤 첫 주문 조회에는 983ms가 걸렸습니다.

| 예열 후 API 작업 | 횟수 | 중앙값 | P95 |
| --- | ---: | ---: | ---: |
| 이름과 유형으로 검색 | 300 | 5.45 ms | 15.06 ms |
| 두 단계 탐색 | 100 | 8.94 ms | 22.96 ms |
| 연결 3만 개 중 다음 12개 | 200 | 3.54 ms | 8.88 ms |
| 개체명 수정 및 이력 저장 | 50 | 10.16 ms | 22.02 ms |

P95는 작업의 95%가 해당 시간 안에 끝났다는 뜻입니다. 브라우저 그리기, AI 생성, 전체 KG 규칙 추론, 동시 사용자 부하는 포함하지 않습니다.

**직접 시험하려면** 설치 ZIP을 푼 폴더에서 Java 21과 Python 3.9 이상으로 아래 명령을 실행하세요. 대용량 파일은 로컬에서 생성합니다. 측정 결과와 상세 절차는 ZIP의 `benchmarks/RESULTS.md`에 있습니다.

```sh
python3 benchmarks/generate.py cafe.json --orders 120000
python3 benchmarks/measure.py cafe.json run-120k
java -jar .agents/skills/ontology-studio/ontology.jar ui --review run-120k/review --port 0
```

패널에서 `m0`을 검색하면 주문항목 3만 개가 연결된 음료를 확인할 수 있습니다. 일반 프로젝트에서는 같은 JAR의 `kg-import <검토폴더> <입력.json.gz>`와 `kg-export <검토폴더> <새파일.ttl>` 명령도 사용할 수 있습니다.

<details>
<summary>이전 버전의 소스 빌드와 웹 편집기 사용법 펼치기</summary>

## 소스 빌드 및 이전 버전

소스에서 java 폴더의 mvn install로 빌드합니다. UI 소스를 수정한 경우 프로젝트 루트에서 npm ci와 npm run build를 먼저 실행하세요. 아래는 기존 Node 버전 사용법입니다.

# Onto Studio v5 · 산출물 기반 온톨로지 생성

기본 사용 방식은 START-HERE.md의 프로젝트 스킬입니다. 별도 서버 없이 Codex Desktop에서는 $ontology, Claude Code에서는 /ontology로 호출합니다. 스킬 번들은 npm run skill로 다시 빌드합니다. 텍스트 규칙으로 후보를 생성한 뒤 현재 대화에서 근거가 있는 추가 후보를 --facts로 보완하고 사용자가 고른 항목만 새 TTL 파일로 내보냅니다.

## 선택 사항 · 기존 편집기에서 검토

산출물 탭에서 예제 분석 또는 파일 선택 후 후보를 직접 수정하세요. ‘규칙 후보 선택’은 AI 단독 후보를 제외합니다. 관계에 필요한 양 끝 클래스와 근거의 파일명·위치는 함께 생성됩니다. 원문 전체 인용은 기본 해제 상태입니다. 작업 모델에 직접 반영하거나 병합본 TTL을 저장할 수 있습니다. 새 온톨로지에 반영하려면 먼저 새 파일을 만드세요. 코드와 사용자 인터페이스는 독립 AI 검토 뒤 수정했으며 결과는 REVIEW.md에 정리했습니다.

선택적인 CLI 연동은 사용자 컴퓨터에 설치되어 로그인한 codex 또는 claude 실행 파일을 사용합니다. PATH에 없다면 ONTO_CODEX_BIN 또는 ONTO_CLAUDE_BIN에 절대 경로를 지정합니다. 서버는 선택된 텍스트만 표준 입력으로 전달합니다. 기본값은 Codex이며 별도 API 키를 받지 않습니다. CLI 옵션이 호환되는 버전과 서비스 사용 권한이 필요합니다. 선택 행에 민감한 정보가 포함되어 있지 않은지 확인하세요. AI 호출 실패 시 규칙 후보가 유지됩니다. 이 환경에서는 Codex CLI의 실제 모델 요청이 인증 단계에서 실패해 외부 서비스 응답은 검증하지 못했습니다. Claude CLI의 실행 옵션을 확인했지만 계정 연결은 검증하지 못했습니다. 프로젝트 스킬은 중첩 CLI 호출과 무관하게 동작합니다.

# Onto Studio · OWL 웹 편집기

## v4 실행

배포 ZIP을 풀고 Node.js 22 이상과 Java 17 이상이 PATH에 있는 상태에서 해당 폴더에서 `npm start`를 실행합니다. 브라우저로 http://127.0.0.1:8080/ 을 여세요. 서버는 로컬에서만 접속할 수 있습니다. HTML만 열면 HermiT와 SHACL을 사용할 수 없습니다.

## v4에서 추가된 기능

### 모순 원인 확인

examples/consistency.ttl을 열고 추론 탭에서 HermiT를 선택합니다. 모순 원인 분석을 누르면 두 유형 선언, 두 상속 관계, 서로소 정의로 구성된 공리 5개가 표시됩니다. 항목을 펼치면 원문 IRI를 확인할 수 있습니다. examples/hermit.ttl은 전체 모델이 일관되지만 개체가 존재할 수 없는 클래스가 있는 예제입니다. 해당 클래스 아래에서 원인 3개를 확인할 수 있습니다.

논리 공리를 하나씩 제거하며 HermiT로 재검사합니다. 결과는 한 항목이라도 더 빼면 같은 모순을 재현할 수 없는 공리 집합 한 가지입니다. 모든 가능한 원인이나 공리 개수가 가장 적은 설명을 보장하지 않습니다. 설명 입력은 논리 공리 150개까지이며 모델에 따라 60초 제한에 먼저 도달할 수 있습니다.

### SHACL 검증

기본 커머스 모델에서 SHACL → 검증 실행을 누릅니다. 주문 101에 상품이 누락되어 위반 1건이 나타납니다. 대상 이름을 눌러 편집기로 이동하세요. 상품 유형의 개체를 만들고 주문 101의 객체 속성 값에서 상품 포함 관계로 연결한 후 다시 검사합니다. 다른 모델을 사용할 때는 제약 문서를 바꾸세요. 규칙과 보고서는 각자 파일로 저장하며 수정한 규칙은 새로고침 전에 저장해야 합니다.

Java 프로세스에서 Apache Jena 5.4.0의 SHACL 라이브러리를 사용합니다. 별도 Fuseki 서버는 시작하지 않습니다. 명시된 데이터에만 적용하며 명시적인 sh:targetClass, sh:targetNode, sh:targetSubjectsOf 또는 sh:targetObjectsOf가 있는 Turtle 규칙이 필요합니다. SPARQL 및 실행형 제약은 범위 밖입니다. 위반 없음은 검증 대상이 하나도 없을 때도 나타날 수 있습니다. 화면에는 최대 1,000건을 표시하고 보고서에는 전체 결과를 담습니다.

### 로컬 Imports

examples/root.ttl을 열면 Imports 탭으로 전환됩니다. 참조 파일 선택에서 examples/sales.ttl과 examples/core.ttl을 선택합니다. 하나라도 누락되면 병합할 수 없습니다. 온톨로지 IRI와 버전 IRI를 확인하고 현재 모델에 병합을 누릅니다. 가져온 클래스와 관계가 편집 및 추론에 반영됩니다. 원본 파일은 그대로 유지되며 실행 취소로 이전 모델을 복구할 수 있습니다.

각 참조 파일에는 명명된 owl:Ontology 선언 하나가 필요합니다. 절대 IRI를 권장합니다. 인터넷에서 자동으로 다운로드하지 않습니다. 참조된 파일만 재귀적으로 한 번씩 병합하고 owl:imports 및 가져온 온톨로지의 타입·버전 선언을 제거합니다. 별도 파일의 변경 사항은 자동 동기화되지 않습니다. SHACL과 HermiT는 미해결 imports가 있으면 실행하지 않습니다.

### 분석 및 검증 기록

REA JVM으로 Protégé 5.6.6의 ExplanationManager 계열 및 MissingImportWizard, OntologyImportWizard, GetImportsVisitor 등 클래스 6개를 추가 분석했습니다. evidence/explanations에 해당 멤버 해시와 결과가 있습니다. 설명 서비스와 가져오기 목록 관리 구조를 참고했습니다. 공리 제거 알고리즘, 로컬 파일 매칭, Jena 검증은 웹 버전에서 독립 구현했습니다. npm test는 기본 편집 및 참조 병합 검사를 포함합니다. DL_TEST=1 npm test로 HermiT와 Jena 통합 검사를 함께 실행합니다. JSON 요청 본문은 모델과 규칙을 합쳐 2 MiB까지 허용합니다.

## HermiT 사용 예시

1. 추론 탭에서 ‘추론 예제 열기’를 누릅니다. 현재 문서를 바꾸기 전 별도로 저장하세요.
2. 추론 탭으로 돌아가 ‘HermiT · OWL 2 DL’을 선택합니다. 모델 변경 후 추론 탭을 다시 열면 재계산됩니다.
3. 구매금액 1,500만 원인 홍길동이 우수고객으로 분류되고 주문 서비스의 인증 서비스 의존 관계가 도출됩니다. ‘고객이면서 상품인 항목’은 개체가 존재할 수 없는 클래스로 표시됩니다. 인스턴스가 없으므로 이 정의만으로 전체 모델이 모순이 되지는 않습니다.
4. SPARQL에서 아래 질의를 실행하고 ‘추론 포함’을 켜 HermiT 결과를 비교합니다. false에서 true로 바뀝니다.

```sparql
ASK { <https://example.org/shop#Hong> a <https://example.org/shop#VIP> }
```

5. examples/consistency.ttl을 열어 HermiT를 실행하면 온톨로지 전체 모순으로 분류와 내보내기가 중단됩니다. 원본 저장은 계속 가능합니다.

### 구현과 한계

Protégé 5.6.6의 OWLReasonerManagerImpl 및 ClassificationRunner 등 5개 클래스를 REA JVM으로 추가 분석했습니다. evidence/manager에 분석 대상 해시와 결과가 있습니다. 일관성 검사, 선택한 추론 작업의 사전 계산, 자원 해제 흐름을 참고해 로컬 Node 서버와 Java 실행부를 독립 구현했습니다. 논리 계산에는 기존 OWL API 5.1.20과 HermiT 1.4.5.519를 사용합니다. 요청마다 격리된 Java 프로세스를 실행하고 종료합니다. Protégé 플러그인이나 자체 제작 DL 알고리즘은 포함하지 않습니다.

OWL 2 DL 프로파일 검사 후 일관성, 충족 불가능한 명명 클래스, 명명 클래스 간 상속과 동등 관계, 개체 유형, 객체·데이터 속성 계층, 명명된 개체 간 객체 속성 값을 확인합니다. 표, TTL 추가분 및 SPARQL에는 이 범위의 새 문장만 사용합니다. 전체 논리적 귀결의 열거, 익명 개체 생성은 제공하지 않습니다. 입력은 최대 2 MiB의 N-Triples이고 미해결 owl:imports는 차단합니다. 동시에 1개 요청만 허용하며 Java 힙 512 MiB, 실행 60초, 원본 중복 제거 전 후보 50,000건을 상한으로 둡니다. 신뢰할 수 있는 모델을 로컬에서 사용하세요.

배포본에는 실행용 클래스와 원본 Maven JAR이 들어 있습니다. 소스에서 다시 만들 때는 Node.js, JDK 17 이상, Maven을 설치하고 npm ci, npm run dependencies, npm run compile, npm run build 순서로 실행합니다. API 변경 후에는 npm run build로 runtime.cjs도 갱신해야 합니다. Linux에서 DL_TEST=1 npm test로 통합 테스트를 실행합니다. Java 구성 요소는 backend/pom.xml 및 backend/dependencies.txt에서 확인할 수 있습니다. 각 JAR에 포함된 라이선스와 고지를 참조하세요.

## 작업 시작

 처음에는 커머스 예시가 열립니다. 새 파일로 온톨로지 이름과 기본 IRI를 설정하거나 열기에서 Turtle 파일을 선택하세요. 작업은 현재 브라우저의 로컬 저장소 한 곳에 보관됩니다. 작업 전환 전과 종료 전에 TTL 저장을 권장합니다. 서버로 전송하지 않습니다.

## 기존 웹 기능

- **브라우저 규칙** 옵션은 원본과 분리된 결과 및 적용 규칙을 표시합니다. 명명된 클래스와 속성 계층 이행, 유형 전파, 동등 클래스·속성의 양방향 상속, 역속성, 도메인과 범위를 처리합니다. 동일 개체가 owl:disjointWith로 연결된 두 클래스에 동시에 속하는지 검사합니다. examples/consistency.ttl 파일을 열어 VIP → 회원 → 고객 상속으로 생긴 상품과 고객의 충돌을 확인할 수 있습니다. 익명 제약과 데이터 타입 추론은 적용하지 않습니다.
- **SPARQL** 탭에서 질의 실행 후 추론 포함을 선택해 다시 실행하면 상위 유형도 조회됩니다. Oxigraph WebAssembly가 브라우저 내부에서 SELECT, ASK, CONSTRUCT, DESCRIBE를 처리합니다. 쓰기 질의는 지원하지 않습니다. 결과 표와 JSON은 처음 1,000행까지 제공하며 질의 자체는 모두 실행하므로 큰 그래프에는 LIMIT을 사용하세요. 웹 워커 작업 제한은 20초이며 추론은 최대 25,000개 신규 문장까지 계산합니다.
- **Fuseki** 탭에서 데이터셋 주소(예시 http://localhost:3030/knowledge)와 명명 그래프의 HTTP(S) IRI를 입력합니다. 서버에서 불러오기는 GET, 서버에 저장은 확인 후 PUT으로 대상 그래프 전체를 교체합니다. 공유 그래프의 최신 내용은 먼저 별도로 백업하세요. 병합, 변경 충돌 감지, 인증 설정은 없습니다. 브라우저에서 접근 가능하고 교차 출처 요청을 허용하는 서버가 필요합니다. 편집기와 Fuseki의 자동 동기화는 없습니다.
- **RDF/XML** 버튼은 현재 원본 모델을 .rdf로 내려받습니다. 열기에서 XML 형식의 .owl, .rdf, .xml도 사용할 수 있습니다. OWL/XML과 RDF/XML은 다른 구문입니다.
- **실행**은 압축 해제 후 Node 24에서 npm start로 로컬 서버를 시작하고 http://127.0.0.1:8080/ 에 접속하세요. HermiT를 쓰려면 backend 폴더를 함께 유지하세요. 단일 HTML 직접 열기는 브라우저 보안 설정에 따라 제한될 수 있습니다.

## 사용 예

1. 클래스 탭에서 주문을 선택합니다. 상위 클래스의 제약 추가에서 상품 포함, some, 상품을 선택합니다.
2. 소속 개체의 새 개체로 주문 102와 Order102를 입력합니다. 개체 탭에 주문 유형이 연결됩니다.
3. 데이터 속성 값에서 주문 금액, 42000, xsd:decimal을 입력합니다. 객체 속성 값에서 주문 고객과 고객 1을 연결합니다.
4. TTL 저장 후 다시 열어 확인합니다. 저장 파일은 Turtle 호환 N-Triples 구문을 사용합니다. 주석의 언어와 데이터 타입은 유지하며 원본 접두사, 공백, 주석문, 익명 노드 ID는 달라질 수 있습니다.

## REA 분석 기록

분석 기준은 [Protégé Desktop 5.6.6 OWL 편집기 JAR](https://repo.maven.apache.org/maven2/edu/stanford/protege/protege-editor-owl/5.6.6/protege-editor-owl-5.6.6.jar)입니다. 원본 SHA-256은 504fc4607633ba713f12d709bb96dd21ac7d9ca03ca86782d5bf275516bcadde 입니다.

[REA 스킬](https://github.com/morluto/rea/blob/659bea0dcd8ef85c32539549185d0c2d750c74f2/.agents/skills/reverse-engineer-anything/SKILL.md)의 JVM 절차를 적용했습니다. npm rea-agents 7.2.0 CLI에는 해당 명령이 없어 같은 저장소 커밋의 src/composition/jvm.ts를 esbuild로 번들하고 createJvmAnalysisProvider를 직접 호출했습니다. evidence/run.cjs는 당시 사용한 호출 코드이며 앱의 실행 의존성이 아닙니다. evidence/members.sha256의 11개 원본 멤버를 상대 경로 그대로 frames.jar로 묶고 Vineflower 1.11.1로 정적 분석했습니다. evidence 폴더에 도구 점검과 실행 결과 JSON을 담았습니다. 배포본의 바이트코드와 복원한 Java는 실행하거나 웹 앱에 포함하지 않았습니다.

| 배포본 근거 | 확인한 구조 | 웹 구현 |
|---|---|---|
| plugin.xml | OWLClassesTab, OWLObjectPropertiesTab, OWLDataPropertiesTab, OWLIndividualsTab, OWLAnnotationsPropertiesTab | 엔티티 종류별 탐색 |
| OWLClassDescriptionFrame | EquivalentClasses, SubClass, Members, DisjointClasses 등 | 동등·상위·서로소 클래스, 소속 개체와 일부 익명 제약 |
| OWLObjectPropertyDescriptionFrame 및 DomainsAndRangesFrame | SuperProperty, Inverse, Domain, Range, Equivalent, Disjoint, Chain | 명명된 속성 간 관계와 정의역·치역. 속성 체인 폼 제외 |
| OWLDataPropertyDescriptionFrame 및 DomainsAndRangesFrame | 상위·동등·배타 속성 및 도메인과 범위 | 클래스와 XSD 타입 선택 |
| OWLIndividualFrame 및 OWLIndividualPropertyAssertionsFrame | 유형, 동일·다른 개체, 긍정 및 부정 속성 단언 | 유형과 개체 관계, 긍정 객체·데이터 값 |
| CreateInstanceOfSelectedClassAction | getLastSelectedClass → getOWLClassAssertionAxiom → AddAxiom | 선택 클래스에서 새 개체 생성 시 rdf:type 동시 추가 |
| OWLAnnotationPropertyDescriptionFrame | 도메인·범위 및 상위 주석 속성 | 명명된 클래스와 상위 주석 속성 선택 |
| OWLDatatypeDescriptionFrame, OWLOntologyFrame | 데이터 타입 정의 및 추론 공리 | 전용 화면 미구현 |

## 범위와 검증

정적 분석으로 확인한 구조를 참고해 독립 구현했습니다. 원본 런타임과의 동등성은 확인하지 않았습니다. 한글 화면, 사용처, RDF 원문, 로컬 기록, 제약 입력 방식은 웹 설계 선택입니다. legacy 폴더의 기존 그래프 데모는 별개 앱이며 동기화되지 않습니다.

명시적으로 선언된 명명 엔티티를 편집합니다. 임의의 OWL 문장 전체를 시각적으로 편집할 수는 없습니다. 미지원 문장도 원본 RDF 그래프에 남기지만 엔티티 삭제 시 참조 문장이 제거되므로 백업하세요. 원격 imports 자동 로딩과 AI 추출은 지원하지 않습니다.

Node 24 환경에서 npm ci 후 npm run build로 독립 HTML을 생성합니다. npm test는 /usr/bin/chromium이 있는 Linux에서 Playwright로 로컬 응답을 제공하여 하위 클래스와 개체 생성, 제약, 타입이 있는 값, 재로드, Turtle 왕복, 실행 취소와 다시 실행을 점검합니다.


## 추가 REA 분석과 테스트

동일한 Protégé JAR에서 추론 관련 클래스 4개를 추가 추출했습니다. evidence/inference에 추출한 멤버의 해시와 REA JVM 실행 기록을 첨부했습니다. InferredAxiomsFrameSection의 복원 코드에 상위 클래스, 클래스 단언, 하위 객체·데이터 속성 공리 생성기가 등록되어 있습니다. InferredOWLClassHierarchyViewComponent와 InferredSuperClassHierarchyViewComponent는 추론용 계층 공급자를 참조합니다. 웹에서는 이 구분을 참고해 별도의 결과 표를 구현했습니다. 실제 규칙 엔진은 독립 구현이며 Protégé의 추론기와 동등하지 않습니다.

npm test로 추론, 충돌 감지, SPARQL, RDF/XML 왕복도 확인합니다. 별도 Fuseki 통합 테스트는 localhost:31309/test에 쓰기 가능한 일회용 메모리 데이터셋을 실행한 뒤 FUSEKI_TEST=1 npm test 로 수행합니다. 이 옵션은 테스트용 명명 그래프를 생성합니다. 개발 중에는 Apache Jena Fuseki 5.4.0으로 검증했습니다.

</details>
