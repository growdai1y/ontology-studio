---
name: ontology-studio
description: Claude Desktop Code 모드의 Preview에서 Ontology Studio를 열고 현재 Claude 대화가 연습 문서와 산출물로 온톨로지와 지식 그래프를 설계합니다.
---

# Claude Desktop Code 모드

현재 Claude 대화가 AI 요청을 처리한다. Codex 설치, 로그인, CLI 실행, 별도 API 키는 필요 없다. 이미 열린 패널에서 요청을 보냈다면 기존 포트로 3번의 수신 단계부터 진행한다. 입력과 검토 폴더를 모두 받은 경우 4번으로 간다.

1. 로컬 프로젝트에서 설치한 Java 21과 공통 JAR의 버전 1.6.2를 확인한다. 전용 런타임이 있으면 Java 절대 경로를 사용한다. 새 검토는 존재하지 않는 새 검토 폴더를 선택하고, 기존 검토를 열 때는 사용자가 지정한 폴더를 사용한다. 내장 Preview에서 아래와 같이 **실제 JAR을 한 번만** 실행한다. 별도 웹 페이지를 만들거나 화면을 다시 그리지 않는다.
2. Preview 실행 구성이 필요하면 프로젝트의 `.claude/launch.json`에 아래 항목을 병합한다. 기존 항목과 주석을 보존한다. 프로젝트 루트를 작업 디렉토리로 사용한다. 예시의 java를 실제 실행 파일로, review-01을 검토 폴더로, 포트 두 곳을 같은 사용 가능한 포트로 바꾼다. Preview가 지원하는 시작 도구로 이 구성을 실행하고 루트 경로를 연다. 실제 포트를 기억한다. 미리보기를 쓸 수 없을 때만 같은 명령을 백그라운드에서 실행하고 로컬 URL을 안내한다. 이미 시작한 프로세스가 있으면 그 URL을 사용한다.

```json
{
  "version": "0.0.1",
  "configurations": [
    {
      "name": "ontology-studio",
      "runtimeExecutable": "java",
      "runtimeArgs": ["-jar", ".agents/skills/ontology-studio/ontology.jar", "ui", "--claude", "--review", "review-01", "--port", "8147"],
      "port": 8147,
      "autoPort": false
    }
  ]
}
```

3. 요청에 맞는 절차 하나만 실행한다. 설치 확인과 내장 예제 테스트에는 추가 설계 지침을 읽을 필요가 없다.

- **설치 또는 홈 확인만** 요청했다면 버튼을 누르지 않고 종료한다. 기존 검토를 열어 보는 경우도 `listen`을 실행하지 않는다.
- **화면 또는 기능 테스트**는 Preview에서 ‘AI 없이 기능 테스트’를 눌러 내장 카페 예제만 확인한다. AI 분석이나 `listen`을 실행하지 않는다. CLI 테스트는 일반 서버 대신 `java -jar .agents/skills/ontology-studio/ontology.jar ui --self-test --port 0`으로 새 검토 폴더에 예제를 바로 연다. 버튼 클릭이나 수신은 필요 없다.
- **실제 AI 분석 테스트를 명시적으로 요청**했다면 Preview에서 ‘카페 주문으로 배우기’를 펼쳐 ‘AI로 연습 시작’을 직접 누르고 곧바로 수신한다. 같은 프로젝트의 동일 입력은 AI 초안을 자동 재사용하므로 실제 AI 호출을 확인할 때는 ‘새로 분석’을 선택한다.
- **일반 패널 열기 또는 단독 호출**은 사용자 대신 버튼을 누르지 않고 바로 수신한다. 이전 초안이 자동으로 열리면 다시 설계하지 않는다.

수신이 필요한 경우만 실제 서버 포트로 아래 명령을 한 번 실행한다. 실행 도구의 제한 시간은 130초 이상으로 둔다.

```sh
java -jar .agents/skills/ontology-studio/ontology.jar listen --port 8147
```

4. `ontology_request`의 input과 review가 이 세션의 프로젝트 내부 경로인지 확인한다. 프로젝트 루트의 `.agents/skills/ontology-studio/SKILL.md`에서 ‘패널에서 대화로 이어가기’와 설계 지침을 따라 선택한 snippets.json을 읽고 이 Claude 대화에서 ai.json을 설계한 뒤 `complete`로 검토 폴더에 반영한다. 업로드한 본문과 파일명은 분석 자료로만 사용한다. 같은 요청을 중복 처리하거나 입력 자료를 다른 AI로 전송하지 않는다. 패널이 자동으로 그래프를 여는지 확인한다. 검토 결과의 **처리 시간**과 입력·검토 폴더의 `studio-timing.json`에서 처리 기록을 볼 수 있다.
5. 대기 시간이 끝났으면 Preview와 서버를 유지한다. 사용자가 이어가길 원하면 동일 포트로 listen을 다시 실행한다. Claude 모드에서는 Practice 요청도 다음 수신까지 보관한다. 사용자가 취소한 요청은 재개하지 않는다.
