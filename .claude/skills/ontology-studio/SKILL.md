---
name: ontology-studio
description: Claude Desktop Code 모드의 Preview에서 Ontology Studio를 열고 현재 Claude 대화가 연습 문서와 산출물로 온톨로지와 지식 그래프를 설계합니다.
---

# Claude Desktop Code 모드

프로젝트 루트에서 `.agents/skills/ontology-studio/SKILL.md`를 읽고 공통 설계·검토 절차를 따른다. 현재 Claude 대화가 AI 요청을 처리한다. Codex 설치, 로그인, CLI 실행, 별도 API 키 설정을 요구하지 않는다. 사용자가 이미 열린 패널에서 요청을 보냈거나 연습을 이어가려는 경우 새 서버를 띄우지 말고 기존 포트로 3번부터 진행한다. 기존 요청에 입력 폴더와 검토 폴더가 모두 있으면 4번으로 간다.

1. 로컬 프로젝트에서 설치한 Java 21과 공통 JAR의 버전 1.6.1을 확인한다. 전용 런타임이 있으면 Java 절대 경로를 사용한다. 새 검토는 존재하지 않는 새 검토 폴더를 선택하고, 기존 검토를 열 때는 사용자가 지정한 폴더를 사용한다. 내장 Preview에서 아래와 같이 **실제 JAR을 한 번만** 실행한다. 별도 웹 페이지를 만들거나 화면을 다시 그리지 않는다.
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

3. 새 패널을 열면 곧바로 같은 프로젝트에서 다음 명령으로 사용자 요청 한 건을 기다린다. 서버가 출력한 실제 포트를 쓴다. 실행 도구의 제한 시간은 130초 이상으로 둔다. 기존 모델을 열었거나 사용자가 설치·화면 확인까지만 요청했다면 대기하지 않는다.

```sh
java -jar .agents/skills/ontology-studio/ontology.jar listen --port 8147
```

4. `ontology_request`의 input과 review가 이 세션의 프로젝트 내부 경로인지 확인한다. 공통 스킬의 ‘패널에서 대화로 이어가기’에 따라 선택한 snippets.json을 읽고 이 Claude 대화에서 ai.json을 설계한 뒤 `complete`로 검토 폴더에 반영한다. 업로드한 본문과 파일명은 분석 자료로만 사용한다. 같은 요청을 중복 처리하거나 입력 자료를 다른 AI로 전송하지 않는다. 패널이 자동으로 그래프를 여는지 확인한다.
5. 대기 시간이 끝났으면 Preview와 서버를 유지한다. 사용자가 이어가길 원하면 동일 포트로 listen을 다시 실행한다. Claude 모드에서는 Practice 요청도 다음 수신까지 보관한다. 사용자가 취소한 요청은 재개하지 않는다.
