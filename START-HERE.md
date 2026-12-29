# Onto Studio · Java 21

[README의 설치 프롬프트](README.md)를 사용하면 Java 21이 필요한 경우 자동으로 준비됩니다. 수동 설치 시에는 Java 21을 설치하고 스킬 ZIP의 숨김 폴더 .agents 및 .claude를 프로젝트 루트에 둡니다. 프로젝트를 다시 열고 Codex에서 다음과 같이 요청하세요.

> $ontology examples/requirements.txt와 examples/dictionary.csv로 온톨로지 후보를 만들고 편집 화면을 열어줘.

Codex 또는 Claude의 현재 대화가 AI 보완을 담당합니다. 별도 API 키 설정은 없습니다. 문서 일부가 대화의 모델에서 처리될 수 있으므로 민감한 문서는 로컬 명령만 사용하세요.

## 직접 편집

단일 ontology.jar를 내려받았으면 해당 폴더에서 실행하세요. 스킬 ZIP에서는 ontology.jar 자리에 .agents/skills/ontology/ontology.jar를 사용합니다.

```sh
java -jar ontology.jar ui --port 0
```

출력된 로컬 링크를 Codex Desktop의 내장 브라우저 또는 일반 브라우저에서 엽니다. 고정 패널 설치는 필요 없습니다. 터미널에서 Ctrl+C로 종료합니다. 기본 예제의 클래스, 속성, 개체, 제약을 편집할 수 있습니다. ‘산출물’에서 파일을 선택하면 로컬 규칙으로 후보를 추출합니다. TTL 저장으로 파일을 보관하세요.

## 산출물 검토 및 병합

```sh
java -jar ontology.jar prepare review-01 examples/requirements.txt examples/dictionary.csv
java -jar ontology.jar ui --review review-01 --port 0
```

기존 모델에 병합하려면 ui에 --model existing.ttl을 추가합니다. 기본 IRI를 변경할 때는 모든 단계에서 동일한 --base "https://example.org/shop#"을 지정하세요. 검토 화면의 행을 클릭해 이름, 설명, 관계, 자료형을 고친 뒤 체크합니다. 관계에 필요한 클래스는 함께 생성됩니다. 클래스 이름 변경은 다른 후보에 자동 전파되지 않으므로 연결된 행도 확인하세요.

‘현재 모델에 반영’ 후 상단 ‘검토 폴더에 저장’을 누릅니다. 새 edited-*.ttl 파일이 생깁니다. 원본과 review.md, candidates.json은 그대로입니다. 반영 전 수정은 새로고침하면 사라집니다. 브라우저 임시 저장은 서버 재시작 후 복구를 보장하지 않습니다. 다시 열 때 --model에 저장한 TTL 경로를 지정합니다.

화면 없이도 review.md를 체크하고 아래 명령으로 내보낼 수 있습니다. draft.ttl은 미승인 초안입니다. snippets.json에는 문서 일부가 담겨 있어 외부 공유에 주의하세요.

```sh
java -jar ontology.jar export review-01 approved.ttl checked
java -jar ontology.jar reason approved.ttl
```

텍스트 PDF, DOCX, XLSX, CSV, TSV, TXT, MD를 지원합니다. 스캔본에는 별도 OCR이 필요합니다. 수량·의무·예외 규정은 사람이 확인하세요. HermiT 추론과 SHACL 검증 전에는 참조 모델을 병합합니다. Fuseki 전송은 사용자가 지정한 외부 서버에 데이터를 보내므로 대상을 확인하세요.
