---
name: ontology-studio
description: Ontology Studio 패널을 열고 Practice 또는 산출물 업로드로 Codex 온톨로지 초안을 생성하고 검토합니다.
---
프로젝트 루트의 .agents/skills/ontology-studio/SKILL.md를 읽고 현재 Claude 대화에서 실행하세요. /ontology-studio 호출 즉시 Claude Desktop의 Code 모드에서는 내장 Preview 패널을 먼저 여세요. 내장 미리보기 기능이 없으면 로컬 URL을 제공하세요. 첫 화면은 카페 주문 Practice와 내 산출물 업로드입니다. Claude에서는 --conversation을 생략하세요. 생성 버튼은 사용자가 선택한 본문으로 Codex CLI를 실행합니다. CLI가 없으면 같은 프로젝트를 연 Codex 대화에 요청을 복사해 이어갈 수 있습니다. 직접 설계나 complete 요청은 공통 스킬 안내를 따르세요.

Claude Desktop에서 실행 구성이 필요한 경우 사용 가능한 Preview 도구의 안내를 따르세요. preview_start와 .claude/launch.json을 지원한다면 다음 형식으로 Ontology Studio 구성을 준비하고 preview_start로 해당 이름을 실행하세요. 기존 구성을 보존하고 다른 작업의 서버를 중단하지 마세요. runtimeExecutable에는 실제 Java 21 경로를, review-01에는 이번 검토 폴더를, 포트 두 곳에는 같은 빈 포트를 지정하세요. Preview가 시작한 서버를 공통 스킬의 ui 서버로 사용하세요.

```json
{
  "version": "0.0.1",
  "configurations": [
    {
      "name": "ontology-studio",
      "runtimeExecutable": "java",
      "runtimeArgs": ["-jar", ".agents/skills/ontology-studio/ontology.jar", "ui", "--review", "review-01", "--port", "8147"],
      "port": 8147
    }
  ]
}
```
