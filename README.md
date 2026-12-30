# Ontology Studio 1.5.6

산출물을 업로드하면 현재 Codex 대화에서 온톨로지를 생성합니다. **온톨로지**에서는 개념과 규칙을, **지식 그래프 (KG)**에서는 개별 기록과 값을 한눈에 볼 수 있습니다. 상자나 화살표를 눌러 근거를 확인하고 AI 초안을 수정하세요.

**카페 주문으로 배우기**를 펼치고 **Codex로 연습 시작**을 누르면 내장 카페 문서 3개를 분석한 뒤 그래프가 열립니다. 프롬프트를 복사할 필요가 없습니다.

**프로젝트 KG**에서 대용량 데이터를 연결하고 전체 구조와 개별 기록을 오가며 수정할 수 있습니다. 가상 카페 주문 12만 건으로 [성능을 확인했습니다](#대용량-프로젝트-kg).

**카페 예제**에서 [카페 VIP 판정](#카페-vip-판정)을 실행해 월별 결제 내역과 판정 근거를 확인하세요.

## 1.5.6 설치 프롬프트

**Codex Desktop에서 설치할 프로젝트의 로컬 대화**를 열고 아래 블록을 그대로 붙여 넣으세요. Codex가 GitHub에서 설치본을 내려받습니다. 기존 Studio를 업데이트할 때는 먼저 작업을 저장하고 서버를 종료하세요.

```text
현재 로컬 프로젝트에 Ontology Studio 1.5.6을 설치하거나 업데이트하고 내 산출물 업로드 화면까지 열어 줘. 아래 절차를 직접 실행해.

1. 프로젝트 절대 경로를 기록해. 새 임시 폴더에 아래 GitHub ZIP을 내려받고 압축을 풀기 전에 SHA-256을 확인해.
https://raw.githubusercontent.com/growdai1y/ontology-studio/deee296904746dd5dd2145d5bb602e7d52cae325/distributions/Ontology-Studio-1.5.6-local.zip

SHA-256
ea25027bdc39c5ea2b339e711241d9dda542b3117761dea606bf342d245cae9d

다운로드에 실패하거나 해시가 다르면 중단하고 알려 줘. 다른 버전으로 대체하지 마.

2. 압축을 풀고 Ontology-Studio-1.5.6-local 폴더에서 설치 스크립트를 검토한 뒤 운영체제에 맞는 명령 하나를 실행해. <프로젝트 절대경로>는 실제 경로로 바꿔.
Windows PowerShell
& ".\scripts\install.ps1" -Project "<프로젝트 절대경로>"
macOS 또는 Linux
bash "./scripts/install.sh" "<프로젝트 절대경로>"

기존 Studio가 실행 중이거나 사용자 파일과 충돌하면 강제 종료하거나 덮어쓰지 말고 알려 줘. 기존 모델과 검토 결과는 보존해. Java 21이 없으면 설치 스크립트가 프로젝트 전용 런타임을 설치하게 해.

3. 프로젝트의 .agents/skills/ontology-studio/에서 SKILL.md, ontology.jar, fuseki.jar를 확인해. 설치된 runtime/bin/java(Windows는 java.exe)가 있으면 그 경로를, 없으면 시스템 Java 21을 사용해. 설치된 JAR의 --version 출력이 1.5.6인지 확인하고 다르면 중단해.

4. 프로젝트에서 아래 명령을 실행해. 이번에는 새 검토 세션으로 시작해.
java -jar "<설치된 ontology.jar 경로>" ui --conversation --port 0

5. 출력된 127.0.0.1 URL을 Codex Desktop 오른쪽 패널에 열고 상단 버전 1.5.6과 ‘내 산출물 업로드’의 ‘파일 선택’, ‘폴더 선택’ 버튼을 확인해. 패널을 열 수 없으면 URL을 알려 줘. 서버는 실행 상태로 두고 폴더 지정과 분석은 내가 직접 할게. AI 분석, 운영 서버 접속, 배포 스킬 설치는 하지 마. 이번에 만든 임시 폴더만 정리하고 설치 경로와 URL, 실제 확인 결과를 한국어로 알려 줘.
```

[1.5.6 ZIP 직접 다운로드](https://raw.githubusercontent.com/growdai1y/ontology-studio/deee296904746dd5dd2145d5bb602e7d52cae325/distributions/Ontology-Studio-1.5.6-local.zip) · [PC 설치 안내](local-validation/README.md) · [트리플 저장 방식](local-validation/GUIDE.md)

### 내 문서와 폴더 업로드

**내 산출물 업로드**에서 파일을 지정하거나 **폴더 선택**을 누르세요. 선택한 폴더와 하위 폴더의 텍스트 PDF, DOCX, XLSX, CSV, TSV, TXT, MD를 한 문서씩 읽습니다. 지원하지 않는 형식은 건너뜁니다. 읽어 들인 문서는 상대 경로로 구분하므로 `영업/용어사전.csv`와 `정산/용어사전.csv`처럼 이름이 같은 파일도 출처를 구별할 수 있습니다.

**1.5.6에서는 문서를 업로드할 때 파일 크기, 문서 수, 행과 열 수, 글자 수에 고정 상한을 두지 않습니다.** 큰 문서를 읽을 수 있는지는 브라우저와 Java가 사용할 수 있는 메모리에 따라 달라집니다. DOCX와 XLSX처럼 내부에 압축된 파일이 있는 문서는 압축 해제 안전 검사에서 중단될 수 있습니다. **건너뛴 파일과 이유**를 확인하고 분석할 문서와 행을 선택하세요.

**Codex CLI**로 분석할 때는 선택한 내용이 크면 Studio가 여러 요청으로 자동 분할합니다. 요청이 늘면 처리 시간이 길어지고 사용량이 추가로 차감될 수 있습니다. 외부 모델이 한 번에 처리할 수 있는 입력·출력 크기와 서비스 이용 한도는 그대로 적용됩니다. 전송할 행에서 민감한 내용은 미리 제외하세요.

### 카페 주문으로 로컬 Fuseki 살펴보기

카페 연습(Practice)에서는 **프로젝트 KG** 탭을 제거했습니다. 연습용 주문은 **지식 그래프 (KG)**에서 살펴보고 **로컬 Fuseki**에서 바로 조회하고 검증하세요. 직접 업로드한 문서에서는 **검토표**와 **프로젝트 KG**를 계속 사용할 수 있습니다. Fuseki와 저장소인 TDB2가 함께 설치됩니다.

1. **저장 구조**에서 주문 1042의 아메리카노 수량을 관계형 데이터베이스(RDB)의 테이블 조인과 RDF의 관계 탐색으로 각각 어떻게 찾는지 비교하세요.
2. **데이터 조회**에서 `주문 1042`를 검색하세요. 주어를 누르면 같은 주문에 관한 사실을 모아 볼 수 있습니다.
3. **검증·저장**에서 **검증 실행**을 누르세요. 기본 검사는 **고급 설정**을 펼치지 않아도 실행됩니다. **검증본 생성**은 검사를 다시 실행하고 통과한 모델과 규칙, 결과를 검토 폴더의 `releases` 아래에 저장합니다.

**가상 주문 KG 포함**은 로컬 Fuseki에서 기본으로 켜져 있습니다. 수정하지 않은 내장 카페 예시 답안은 주문 데이터를 포함해 **947개 트리플**입니다. 이 설정은 로컬 조회와 검증본에 적용되며 **모델 확인**과 내보내기의 KG 선택은 바꾸지 않습니다.

조회와 검증이 끝나면 임시 서버와 저장소를 정리합니다. 운영 서버 반영은 별도 배포 스킬에서 처리합니다.

<details>
<summary>이전 1.4.0 설치 프롬프트와 다운로드</summary>

Codex Desktop에서 **설치할 프로젝트의 로컬 대화**를 열고 아래 블록 전체를 복사해 보내세요. ZIP 다운로드부터 설치와 패널 확인까지 한 번에 요청할 수 있습니다.

```text
지금 열려 있는 로컬 프로젝트에 월별 VIP 판정과 대용량 프로젝트 KG를 지원하는 Ontology Studio 1.4.0을 설치하거나 업데이트하고, 새 패널이 열리는 것까지 확인해 줘. 아래 단계를 직접 실행해 줘.

1. 현재 프로젝트 루트의 절대 경로를 기록하고 별도 임시 폴더에 아래 ZIP을 다운로드해. 해시를 검증한 ZIP 안의 설치 스크립트를 사용해.
https://raw.githubusercontent.com/growdai1y/ontology-studio/4d6c0bc7ed036cb9d278904329bad0ded40b0ca6/distributions/Ontology-Studio-1.4.0.zip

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

[1.4.0 설치 ZIP 직접 다운로드](https://raw.githubusercontent.com/growdai1y/ontology-studio/4d6c0bc7ed036cb9d278904329bad0ded40b0ca6/distributions/Ontology-Studio-1.4.0.zip) · [시작 안내](START-HERE.md)

</details>

## 1.5.6 설치와 업데이트

Windows에서 `C:\dev\ontology-studio` 프로젝트를 사용하면 기존 패널 작업을 저장하고 서버를 종료한 뒤 ZIP을 풀고 **Install-Windows.cmd**를 실행하세요. 다른 위치에서는 프로젝트 폴더를 이 파일 위로 끌어 놓으세요. 설치가 끝나면 Codex Desktop에서 해당 프로젝트의 새 로컬 대화를 열고 `$ontology-studio`를 입력하세요.

직접 설치할 때는 압축을 푼 폴더에서 운영체제에 맞는 명령 하나를 실행하세요. 프로젝트 폴더는 이미 존재해야 합니다.

```sh
bash scripts/install.sh "/path/to/project"
```

```powershell
& .\scripts\install.ps1 -Project "C:\work\project"
```

설치 프로그램은 JAR의 SHA-256과 예제 분석을 검증합니다. Java 21이 없으면 프로젝트 전용 Temurin 런타임을 내려받습니다. 수정되지 않은 1.0.0, 1.1.0, 1.1.1, 1.2.0, 1.2.1, 1.3.0, 1.4.0, 1.5.0, 1.5.1, 1.5.2, 1.5.3, 1.5.4, 1.5.5 및 이전에 안내한 1.4.0-local(18e7fea9… ZIP) 배포본은 업데이트할 수 있습니다. 해시가 다른 사용자 파일이 있으면 설치를 중단합니다. 이전 이름의 스킬 폴더는 삭제하지 않습니다.

## 그래프로 검토하기

**마우스 휠**을 위로 돌리면 포인터 위치를 중심으로 확대되고 아래로 돌리면 축소됩니다. Ctrl이나 ⌘를 누를 필요가 없습니다. 온톨로지, 지식 그래프, 프로젝트 KG에서 사용할 수 있습니다. 빈 공간을 드래그해 이동하고 **맞춤**으로 전체를 다시 보세요.

1. **온톨로지**는 시작점과 하위 두 단계부터 보여 줍니다. **주문항목**의 ＋를 누르면 메뉴가, **메뉴**의 ＋를 누르면 음료와 디저트가 나타납니다. −로 접고, 검색하거나 시작점을 바꾸거나 **전체 보기**로 모든 노드와 연결을 확인하세요. 연결이 많은 가지는 12개씩 더 열 수 있습니다.
2. **지식 그래프 (KG)**에서 성수점 주문 1042와 연남점 주문 1044를 비교해 보세요. 연습 모델과 용어가 맞으면 가상 매장 3곳, 메뉴 16종, 주문 17건이 표시됩니다. 사용자 문서에서는 근거가 있는 개별 기록만 표시합니다.
3. **검증·추론**에서 월별 VIP고객을 확인하세요. 금액을 누르면 KG의 해당 결제로 이동합니다. SHACL은 주문과 주문항목, 메뉴를 검사합니다. **수량 0으로 시험**은 복사본에서만 실행합니다.
4. 직접 업로드한 문서에서는 **검토표**에서 저장 범위를 정하세요. 화면에서 접은 노드도 선택 상태는 유지됩니다. KG는 별도로 선택하며 KG를 수정하면 함께 선택됩니다. 다시 편집하려면 검토 폴더 전체를 보관하세요.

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

한국 시간의 주문시각으로 달을 나누고 회원별로 각 결제금액을 한 번씩 합산한 뒤 SWRL 비교 규칙을 적용합니다. 규칙, 월별 합계와 결과를 각각 Turtle로 받을 수 있습니다. [VIP 규칙 파일](examples/vip/vip-rule.ttl)과 [월별 입력 및 판정 결과](examples/vip/)를 저장소에서 바로 확인하세요. 판정은 해당 월에만 유효하며 원본 회원의 유형을 바꾸지 않습니다. 이전 연습 모델을 쓰고 있다면 새 Practice를 열어 주세요.

## 대용량 프로젝트 KG

1. 산출물을 업로드해 AI 온톨로지를 만듭니다. **프로젝트 KG → KG 파일 선택**에서 같은 용어와 관계를 사용하는 JSON 또는 JSON.gz를 연결하세요. 파일 형식은 설치 ZIP의 `examples/practice/cafe-kg.json`에서 확인할 수 있습니다.
2. **전체 구조**를 열면 유형별 개체 수와 관계 수를 볼 수 있습니다. 유형을 누르거나 개체 이름의 앞부분 또는 정확한 ID로 검색하세요. ＋와 −로 가지를 여닫고 **여기서 탐색**으로 시작점을 옮기세요. **다음 연결**로 많은 기록을 나눠 볼 수 있습니다.
3. 개체 이름, 연결 대상, 속성값을 선택해 **변경 저장**을 누릅니다. **전체 TTL 저장**은 연결한 모델과 모든 프로젝트 기록을 검토 폴더에 내보냅니다. 다시 편집하려면 `project-kg.sqlite`를 포함한 폴더 전체를 보관하세요.

검토 폴더 하나에 파일 하나를 연결합니다. 압축 해제 후 최대 8 GiB까지 읽으며 실제 처리량은 디스크 여유와 모델 구조에 따라 달라집니다. 프로젝트 KG는 연결 당시의 AI 원안 또는 `--model`로 연 저장 모델을 기준으로 합니다. 이후 초안 수정과 연습용 SHACL·SWRL은 자동 적용되지 않습니다. 초안에 포함해 한 번에 편집하는 소형 KG는 배열별 1,000개까지입니다. 프로젝트 KG에는 이 개수 제한이 없습니다.

### 가상 주문 12만 건으로 측정한 결과

1.3.0에서 개체 **501,200개**, 관계 **840,000개**, 속성값 **601,200개**를 적재했습니다. Linux, CPU 할당량 4코어, Java 21, 힙 상한 384 MiB, 로컬 단일 사용자 환경입니다. 최초 적재 19.71초, 적재 중 최대 RSS 350.4 MiB, 전체 TTL 저장 10.13초를 기록했습니다. 서버 재시작 뒤 첫 주문 조회에는 983ms가 걸렸습니다.

| 예열 후 API 작업 | 횟수 | 중앙값 | P95 |
| --- | ---: | ---: | ---: |
| 이름과 유형으로 검색 | 300 | 5.45 ms | 15.06 ms |
| 두 단계 탐색 | 100 | 8.94 ms | 22.96 ms |
| 연결 3만 개 중 다음 12개 | 200 | 3.54 ms | 8.88 ms |
| 개체명 수정 및 이력 저장 | 50 | 10.16 ms | 22.02 ms |

P95는 작업의 95%가 해당 시간 안에 끝났다는 뜻입니다. 브라우저 그리기, AI 생성, 전체 KG 규칙 추론, 동시 사용자 부하는 포함하지 않습니다.

**직접 시험하려면** GitHub의 [benchmarks 폴더](https://github.com/growdai1y/ontology-studio/tree/main/benchmarks)를 설치 ZIP을 푼 폴더에 복사하세요. 그곳에서 Java 21과 Python 3.9 이상으로 아래 명령을 실행하세요. 대용량 파일은 로컬에서 생성합니다. [측정 결과와 상세 절차](benchmarks/RESULTS.md)를 참고하세요.

```sh
python3 benchmarks/generate.py cafe.json --orders 120000
python3 benchmarks/measure.py cafe.json run-120k
java -jar .agents/skills/ontology-studio/ontology.jar ui --review run-120k/review --port 0
```

패널에서 `m0`을 검색하면 주문항목 3만 개가 연결된 음료를 확인할 수 있습니다. 일반 프로젝트에서는 같은 JAR의 `kg-import <검토폴더> <입력.json.gz>`와 `kg-export <검토폴더> <새파일.ttl>` 명령도 사용할 수 있습니다.

## 패널 열기

| 환경 | 호출 예시 |
| --- | --- |
| Codex Desktop | `$ontology-studio` |
| Claude Desktop의 Code 모드, Claude Code | `/ontology-studio` |

Codex에서는 오른쪽 브라우저 패널, Claude Desktop Code 모드에서는 Preview를 사용합니다. 내장 미리보기 도구가 없는 환경에서는 로컬 링크를 제공합니다. 스킬은 프로젝트의 `.agents/skills/ontology-studio/`와 `.claude/skills/ontology-studio/`에 설치됩니다. 호출이 인식되지 않으면 프로젝트를 다시 여세요.

Codex Desktop에서 스킬로 열면 **Codex · 현재 대화**가 표시됩니다. 별도 CLI 인증 없이 지금 대화의 Codex가 직접 생성합니다. 연습에서는 대화가 수신하지 않으면 내장 자료만 로컬 Codex CLI로 분석합니다. 내 산출물 업로드에서 패널을 연 Codex 작업이 끝났다면 **요청 복사**를 눌러 같은 대화에 보내세요. 이때도 선택한 본문을 다시 업로드할 필요가 없습니다.

Claude Desktop과 독립 실행 모드의 기본 생성 버튼은 로그인된 Codex CLI를 사용합니다. 실행 파일을 찾을 수 없으면 서버 실행 전에 `ONTO_CODEX_BIN`에 실행 파일의 절대 경로를 설정하세요. Windows에서는 codex.exe를 지정하세요. Practice에는 로그인 없이 원문 검토를 연습할 수 있는 **미리 만든 예시 답안 보기**가 있습니다.

[사용법](START-HERE.md) · [UX 및 온톨로지 검토](REVIEW.md) · [Java SDK](java/README.md) · [런타임 목록](scripts/runtimes.txt)

## 1.4.0 소스 빌드와 테스트

저장소 루트의 소스와 설치 스크립트는 1.4.0 기준입니다. 1.5.6은 위 설치 프롬프트가 내려받는 ZIP 안의 스크립트로 설치하세요.

JDK 21과 Maven 3.9를 사용합니다. UI를 수정했다면 Node.js 22 이상에서 아래 첫 두 명령으로 Java 리소스도 갱신합니다. Chromium 테스트는 Linux의 /usr/bin/chromium을 사용합니다.

```sh
npm ci --ignore-scripts
npm run build
mvn -f java/pom.xml install
npm test
node test-java.cjs
node test-graphs.cjs
node test-scope.mjs
python3 test-vip.py examples/cafe-review
node test-practice-auto.cjs
node test-practice.cjs
node test-conversation.cjs
```

배포 시 java/launcher/target/ontology.jar를 .agents/skills/ontology-studio/ontology.jar로 복사하고 scripts/ontology.sha256을 갱신합니다. 설치 스크립트는 예제 문서와 고정된 AI 제안 파일로 실제 초안 생성을 검사합니다.

독립 Node 웹 버전은 npm start로 실행합니다. 로컬에서 선택한 행을 확인하고 Codex CLI로 보내는 데 동의해야 AI 초안이 만들어집니다. CLI 실행 경로는 ONTO_CODEX_BIN으로 지정할 수 있습니다. PDF·Office 파일과 서버 검증 기능은 별도 백엔드 빌드가 필요합니다. [이전 웹 버전 기록](legacy/README-v4.md)
