# Ontology Studio 1.5.2 · 로컬 검증판

Java 21용 데스크톱 테스트 빌드입니다. Studio와 함께 Apache Jena Fuseki 5.4.0을 설치합니다. 별도 서버 설정이나 운영 인증정보가 필요 없습니다. 이 ZIP만 사용하세요. 기존 1.4.0 설치 링크는 원래 버전입니다.

## PC에서 확인하기

1. 기존 작업을 저장하고 이전 Studio를 종료합니다. ZIP을 풀고 그 폴더에서 기존 프로젝트 또는 빈 테스트 프로젝트에 설치합니다. 프로젝트 폴더는 미리 만들어 두세요. 기존 공식 1.4.0, 1.5.0, 1.5.1과 지원하는 compact 및 1.4.0-local 빌드는 원본 해시를 검사합니다. 설치본이 수정된 경우 빈 프로젝트를 사용하세요.

   Windows PowerShell

   ```powershell
   & ".\scripts\install.ps1" -Project "C:\work\studio-test"
   ```

   macOS 또는 Linux

   ```sh
   bash ./scripts/install.sh "$HOME/studio-test"
   ```

2. 설치한 프로젝트의 Codex Desktop 로컬 대화에서 `$ontology-studio`를 실행합니다. 카페 예제를 펼쳐 연습을 진행하거나 문서를 엽니다. AI 분석은 선택한 내용을 Codex로 보냅니다. 운영 Fuseki 전송과는 별개입니다.
3. AI 호출 없이 확인하려면 압축을 푼 폴더에서 아래 명령으로 내장 예시 답안을 엽니다. Java가 PATH에 없으면 java 대신 프로젝트의 .agents/skills/ontology-studio/runtime/bin/java 또는 java.exe 경로를 사용합니다. 출력된 127.0.0.1 URL을 데스크톱 브라우저에서 엽니다.

   ```sh
   java -jar .agents/skills/ontology-studio/ontology.jar ui --review examples/cafe-review --port 0
   ```

4. 카페 예제에서 **로컬 Fuseki** 탭을 엽니다. 주문 내역까지 보려면 **가상 주문 KG 포함**을 선택하세요. 모델을 이미 반영했다면 **로컬 검증** 탭을 사용하세요. **검증·저장**에서 기본 조건으로 **검증 실행**을 누릅니다. **검증본 생성**을 누르면 다시 검사하고 검토 폴더의 releases 아래 새 폴더에 모델, SHACL 규칙, ASK 질의, 결과, 매니페스트를 저장합니다. 일반 편집본은 기존처럼 검토 폴더에 저장합니다.
5. ASK를 `ASK { ?s <urn:missing:predicate> ?o }`로 바꾸면 검증 실패가 표시되어야 합니다. 실패 시 새 검증본이 생기지 않습니다. 검증 후 앱을 닫아도 편집본과 검증본은 유지됩니다.

## 트리플 읽기

**로컬 Fuseki → 트리플 보기**에서 실제 Fuseki 조회 결과를 확인하세요. 처음 보는 Fuseki와 트리플 안내서(GUIDE.md)에 카페 주문 예시와 저장 방식이 있습니다.

## 검증 범위

현재 모델만 검사합니다. 검토표 선택과 KG 포함 여부를 확인하세요. 별도 대용량 프로젝트 KG는 제외합니다. 요청 전체는 최대 10 MiB입니다. Cloud 미리보기에서는 로컬 검증이 비활성화됩니다.

- SHACL Core 명시 대상, HermiT 일관성 및 만족 불가능한 클래스, 명명 그래프의 SPARQL ASK를 검사합니다. 기본 예시는 클래스 라벨과 OWL 클래스 존재 여부를 검사합니다. 실제 업무 규칙으로 수정하세요. ASK는 기본 트리플 패턴 1~32개만 허용합니다. SERVICE, FROM, 속성 경로, 갱신문을 지원하지 않습니다. 카페 VIP 판정은 기존 검증·추론 화면에서 별도 확인합니다.
- 검사마다 임시 TDB2에 모델 사본을 적재합니다. 임의 루프백 포트에서 읽기 전용으로 실행한 뒤 종료하고 임시 폴더를 정리합니다. 강제 종료 시 임시 파일이 남을 수 있습니다. 기존 3030 서버는 사용하지 않습니다.
- 그래프 IRI는 배포 대상 그래프와 일치해야 하는 식별자입니다. 모델과 규칙은 절대 IRI를 쓰는 N-Triples 구문으로 저장합니다. 검증본 전체와 화면의 매니페스트 SHA-256을 별도 신뢰 경로로 전달합니다. 해시는 서명이 아닙니다.
- 운영 반영은 별도 환경의 ontology-deploy 스킬에서만 수행합니다. 운영 환경과의 추론 및 데이터셋 설정 차이는 별도로 확인하세요. 배포 도구는 빈 노드가 없는 5,000 트리플 이하의 전용 명명 그래프만 지원합니다.

## 구성

화면 상단과 CLI의 `--version` 출력에서 **1.5.2**을 확인하세요. Apache Jena Fuseki Server 5.4.0은 Apache License 2.0으로 배포됩니다. 원본 JAR과 NOTICE를 포함합니다. 배포 도구는 이 ZIP에 포함하지 않습니다.
