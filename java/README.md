# Ontology Studio Java SDK 1.0.0

JDK 21과 Maven 3.9 환경에서 이 문서가 있는 폴더에서 실행합니다. 최초 빌드는 Maven Central 접근이 필요합니다.

```sh
mvn install
mvn -f consumer/pom.xml test
java -jar launcher/target/ontology.jar ui --review review-01 --port 0
```

engine은 Java 라이브러리입니다. launcher는 CLI와 로컬 HTTP 편집 UI를 포함한 실행형 JAR입니다. consumer는 부모 POM을 상속하지 않는 별도 예제 프로젝트입니다. 라이브러리만 설치하려면 mvn -pl engine -am install을 사용합니다. SDK의 repository 폴더에는 사내 저장소에 배포할 부모 POM과 엔진 POM 및 JAR도 포함됩니다. 외부 의존성은 Maven이 해결합니다. 공개 저장소에는 게시하지 않았습니다.

```xml
<dependency>
  <groupId>studio.onto</groupId>
  <artifactId>ontology-engine</artifactId>
  <version>1.0.0</version>
</dependency>
```

```java
import java.nio.file.Path;
import java.util.List;
import studio.onto.OntologyEngine;

// 예제 문서의 첫 번째 후보를 검토자가 승인한 경우
var engine = new OntologyEngine();
var rows = engine.read(Path.of("engine/src/test/resources/requirements.txt"));
var review = engine.design(rows, List.of(new OntologyEngine.Suggestion(0, "class", "", "회원", "")));
var approved = review.facts().getFirst().select(true);
var merged = engine.merge("", "https://example.org/shop#", List.of(approved), false);
System.out.println(engine.select(merged.ttl(), "SELECT * WHERE { ?s ?p ?o } LIMIT 10"));
```

- 앱에서는 design으로 원문과 대조한 AI 제안만 사용합니다. extract는 규칙을 포함하는 저수준 SDK 메서드입니다.
- read는 경로 또는 파일명과 바이트 배열을 받습니다. extract의 두 번째 인수로 같은 문장의 단어에 근거한 Suggestion 목록을 전달할 수 있습니다. 행 번호는 0부터 시작합니다.
- merge는 첫 인수로 기존 Turtle을 받습니다. 반환값의 linked와 impact를 확인하고 저장하세요. impact는 기존 속성에 전역 제약이 추가되는 경우입니다. 마지막 인수가 true이면 근거 문장도 포함될 수 있습니다. 출력은 Turtle과 호환되는 N-Triples입니다.
- reason과 explain은 OWLAPI와 HermiT를 사용합니다. validate는 Jena SHACL Core를 사용합니다. owl:imports는 먼저 로컬에서 병합해야 합니다. select는 로컬 ARQ SELECT 결과를 JSON 문자열로 반환합니다.
- replaceGraph와 readGraph는 지정한 TDB2 폴더의 이름 있는 그래프를 사용합니다. replaceGraph는 해당 그래프를 교체합니다. 단일 프로세스에서 사용하세요.
- 대형 모델의 추론과 설명은 비용이 높습니다. 로컬 신뢰 문서용 편집기를 공개 서버로 노출하지 마세요. 편집기에서 기본 추론 및 대화형 질의는 브라우저에서 실행됩니다. HermiT, SHACL, 산출물 분석과 후보 병합은 Java에서 실행됩니다.
- UI 리소스는 미리 빌드되어 있습니다. 전체 소스의 루트에서 npm ci --ignore-scripts 후 npm run build로 갱신할 수 있습니다. Maven 빌드 후 node test-java.cjs로 Chromium 검토·저장 테스트를 수행합니다.
