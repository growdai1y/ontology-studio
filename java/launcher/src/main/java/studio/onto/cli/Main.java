package studio.onto.cli;

import static studio.onto.OntologyEngine.*;

import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.*;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;
import picocli.CommandLine;
import picocli.CommandLine.*;
import studio.onto.OntologyEngine;

@Command(
    name = "ontology",
    mixinStandardHelpOptions = true,
    version = Main.VERSION,
    description = "Ontology Studio · OWL 문서 분석, 검토, 검증, 편집")
public final class Main implements Runnable {
  static final String VERSION = "1.6.2";
  static final ObjectMapper JSON =
      new ObjectMapper(
              com.fasterxml.jackson.core.JsonFactory.builder()
                  .streamReadConstraints(
                      com.fasterxml.jackson.core.StreamReadConstraints.builder()
                          .maxStringLength(Integer.MAX_VALUE)
                          .build())
                  .build())
          .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
  static final OntologyEngine ENGINE = new OntologyEngine();
  static final Map<String, String> KIND =
      Map.of("class", "클래스", "subclass", "상속", "relation", "객체 속성", "data", "데이터 속성");

  public static void main(String[] args) {
    var app = new CommandLine(new Main());
    app.setExecutionExceptionHandler(
        (error, cmd, parse) -> {
          System.err.println(error.getMessage());
          return 1;
        });
    int code = app.execute(args);
    if (code != 0) System.exit(code);
  }

  @Spec CommandLine.Model.CommandSpec spec;

  public void run() {
    spec.commandLine().usage(System.out);
  }

  static void write(Path file, String text) throws Exception {
    Files.writeString(file, text, StandardOpenOption.CREATE_NEW);
  }

  static String safe(String text) {
    StringBuilder b = new StringBuilder();
    for (char ch : text.toCharArray())
      if ("&<>|*[]_`\\".indexOf(ch) >= 0) b.append("&#").append((int) ch).append(';');
      else b.append(Character.isISOControl(ch) ? ' ' : ch);
    return b.toString();
  }

  static void json(Object data) throws Exception {
    System.out.println(JSON.writeValueAsString(data));
  }

  static List<Candidate> candidates(Path file) throws Exception {
    return Arrays.asList(JSON.readValue(file.toFile(), Candidate[].class));
  }

  static String base(String arg) {
    return arg != null ? arg : System.getenv().getOrDefault("ONTO_BASE_IRI", DEFAULT_BASE);
  }

  /** An active skill turn runs this foreground command. No port discovery or browser automation. */
  @Command(name = "listen", description = "현재 대화에서 로컬 패널의 다음 요청 수신")
  void listen(@Option(names = "--port", required = true) int port) throws Exception {
    if (port < 1 || port > 65535) throw new IllegalArgumentException("패널 포트를 확인하세요.");
    var origin = "http://127.0.0.1:" + port;
    var url = java.net.URI.create(origin + "/api/listen").toURL();
    long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.MINUTES.toNanos(2);
    while (System.nanoTime() < deadline) {
      var connection = (java.net.HttpURLConnection) url.openConnection(java.net.Proxy.NO_PROXY);
      connection.setInstanceFollowRedirects(false);
      connection.setRequestMethod("POST");
      connection.setRequestProperty("X-Studio-Listener", "1");
      connection.setConnectTimeout(3000);
      connection.setReadTimeout(5000);
      try (var in = connection.getInputStream()) {
        var status = JSON.readTree(in.readNBytes(16384));
        if (!status.path("waiting").asBoolean()) {
          json(status);
          return;
        }
      } finally {
        connection.disconnect();
      }
      Thread.sleep(500);
    }
    json(Map.of("timeout", true));
  }

  @Command(
      name = "prepare",
      description = "문서 준비 또는 --facts로 AI 초안 생성",
      mixinStandardHelpOptions = true)
  void prepare(
      @Parameters(index = "0") Path dir,
      @Parameters(index = "1..", arity = "1..*") List<Path> files,
      @Option(names = "--facts") Path suggestions,
      @Option(names = "--base") String namespace)
      throws Exception {
    var rows = new ArrayList<Row>();
    var names = new HashSet<String>();
    for (var file : files) {
      if (!names.add(file.getFileName().toString())) throw new IllegalArgumentException("파일명 중복");
      rows.addAll(ENGINE.read(file));
    }
    json(
        prepareReview(
            dir,
            rows,
            suggestions == null ? null : readSuggestions(suggestions),
            namespace,
            "conversation"));
  }

  record Proposals(List<Suggestion> facts, KnowledgeGraph kg, Path indexed) {
    Proposals(List<Suggestion> facts, KnowledgeGraph kg) {
      this(facts, kg, null);
    }
  }

  static Proposals readSuggestions(Path suggestions) throws Exception {
    var ai = new ArrayList<Suggestion>();
    JsonNode facts = null, kg = null;
    Path indexed = null;
    try (var p = KgIndex.STREAM.createParser(suggestions.toFile())) {
      if (p.nextToken() != JsonToken.START_OBJECT)
        throw new IllegalArgumentException("설계 JSON 객체가 필요합니다.");
      while (p.nextToken() == JsonToken.FIELD_NAME) {
        String key = p.currentName();
        p.nextToken();
        if (key.equals("facts")) facts = JSON.readTree(p);
        else if (key.equals("kg") && p.currentToken() != JsonToken.VALUE_NULL) {
          if (Files.size(suggestions) > 1048576) {
            indexed = suggestions;
            p.skipChildren();
          } else {
            kg = JSON.readTree(p);
            for (String part : List.of("nodes", "edges", "values"))
              if (kg.path(part).size() > 1000) indexed = suggestions;
          }
        } else p.skipChildren();
      }
      if (p.nextToken() != null || facts == null || !facts.isArray())
        throw new IllegalArgumentException("facts 배열을 확인하세요.");
    }
    for (var fact : facts) {
      if (!fact.path("row").isInt()) throw new IllegalArgumentException("AI 후보의 정수 행 ID가 필요합니다.");
      ai.add(JSON.treeToValue(fact, Suggestion.class));
    }
    return new Proposals(ai, indexed == null ? KnowledgeGraph.read(kg) : null, indexed);
  }

  @Command(name = "complete", description = "업로드한 산출물과 대화의 AI 제안으로 초안 생성")
  void complete(
      @Parameters(index = "0") Path dir,
      @Option(names = "--input", required = true) Path input,
      @Option(names = "--facts", required = true) Path suggestions,
      @Option(names = "--base") String namespace)
      throws Exception {
    var run =
        input.getFileName().toString().equals("rows.json")
            ? StudioRun.load(input.toAbsolutePath().getParent())
            : null;
    if (run != null && "done".equals(run.snapshot().path("stage").asText())) run = null;
    try {
      if (run != null) run.startValidation();
      var rows = List.of(JSON.readValue(input.toFile(), Row[].class));
      json(prepareReview(dir, rows, readSuggestions(suggestions), namespace, "conversation", run));
    } catch (Exception ex) {
      if (run != null) run.step("failed");
      throw ex;
    }
  }

  static String origin(String source) {
    return switch (source) {
      case "reference" -> "Codex 예시";
      case "practice", "codex" -> "Codex AI";
      default -> "AI";
    };
  }

  static Map<String, Object> prepareReview(
      Path dir, List<Row> rows, Proposals proposals, String namespace, String provider)
      throws Exception {
    return prepareReview(dir, rows, proposals, namespace, provider, null);
  }

  static Map<String, Object> prepareReview(
      Path dir,
      List<Row> rows,
      Proposals proposals,
      String namespace,
      String provider,
      StudioRun run)
      throws Exception {
    if (run != null) run.step("validation");
    var ai = proposals == null ? null : proposals.facts();
    boolean practice = proposals != null && Intake.isPractice(rows);
    String source = practice && !provider.equals("reference") ? "practice" : provider;
    String attribution = provider.equals("conversation") ? "AI" : origin(source);
    KnowledgeGraph kg =
        practice && proposals.indexed() == null
            ? KnowledgeGraph.practice()
            : proposals == null ? null : proposals.kg();
    var review = ENGINE.design(rows, ai == null ? List.of() : ai);
    var filtered =
        review.facts().stream()
            .map(
                c ->
                    new Candidate(
                        c.kind(),
                        c.subject(),
                        c.name(),
                        c.object(),
                        c.description(),
                        c.evidence().stream()
                            .map(e -> new Evidence(e.file(), e.location(), attribution, ""))
                            .toList(),
                        false))
            .toList();
    var snippets = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < rows.size(); i++)
      if (!review.snippets().get(i).isBlank())
        snippets.add(
            Map.of(
                "row",
                i,
                "file",
                rows.get(i).file(),
                "location",
                rows.get(i).location(),
                "text",
                review.snippets().get(i)));
    if (ai != null && filtered.isEmpty())
      throw new IllegalArgumentException("원문 대조를 통과한 AI 후보가 없습니다. 행 ID와 근거를 확인하세요.");
    var draft =
        ai == null
            ? null
            : ENGINE.merge(
                "", base(namespace), filtered.stream().map(c -> c.select(true)).toList(), false);
    if (draft != null) {
      var result = draft;
      if (kg != null) {
        var citations = kg.evidence(source, JSON.valueToTree(snippets));
        try {
          result = kg.attach(draft, base(namespace), kg, citations);
        } catch (IllegalArgumentException e) {
          if (!practice) throw e;
          // Don't attach the optional sample if the generated schema has different terms.
          kg = null;
        }
      }
      var check = ENGINE.reason(result.ttl());
      if (!Boolean.TRUE.equals(check.get("consistent"))
          || !((List<?>) check.get("unsatisfiable")).isEmpty())
        throw new IllegalArgumentException("논리적으로 모순되는 개념이 있습니다. 원문을 검토하고 다시 생성하세요.");
    }
    if (run != null) run.step("graph");
    Files.createDirectory(dir);
    if (proposals != null && proposals.indexed() != null) {
      var evidence = new HashMap<Integer, JsonNode>();
      for (var snippet : snippets)
        evidence.put((Integer) snippet.get("row"), JSON.valueToTree(snippet));
      try (var in = Files.newInputStream(proposals.indexed())) {
        KgIndex.load(dir, in, base(namespace), draft.ttl(), "AI · snippets.json", evidence);
      } catch (Exception e) {
        Files.deleteIfExists(dir);
        throw e;
      }
    }
    write(
        dir.resolve("snippets.json"),
        JSON.writerWithDefaultPrettyPrinter().writeValueAsString(snippets));
    if (draft == null) {
      return Map.of(
          "snippets",
          snippets.size(),
          "input",
          dir.resolve("snippets.json").toString(),
          "next",
          "AI가 전체 모델을 설계한 뒤 새 폴더에 --facts로 실행하세요.");
    }
    var md =
        new StringBuilder(
            "# "
                + attribution
                + " 온톨로지 초안 검토표\n\n후보 "
                + filtered.size()
                + "건 · 미반영 "
                + review.missed().size()
                + "행 · 검토 전\n\n승인할 후보에 x를 표시하세요. 연결에 필요한 클래스는 함께 생성됩니다. 수량과 의무 조건은 별도로 검토하세요.\n\n");
    int i = 0;
    for (var c : filtered) {
      md.append("- [ ] **C").append(++i).append("** ").append(KIND.get(c.kind())).append(" · ");
      md.append(
          String.join(
              " → ",
              List.of(c.subject(), c.name(), c.object()).stream()
                  .filter(s -> !s.isEmpty())
                  .map(Main::safe)
                  .toList()));
      if (c.kind().equals("data") && c.object().equals("date")) md.append(" (저장 형식 xsd:string)");
      if (!c.description().isEmpty()) md.append(" — ").append(safe(c.description()));
      for (var e : c.evidence())
        md.append("\n  - ").append(safe(e.file() + " · " + e.location() + " · " + e.origin()));
      md.append('\n');
    }
    md.append("\n## 미반영 위치\n");
    for (int index : review.missed())
      md.append("\n- ")
          .append(safe(rows.get(index).file() + " · " + rows.get(index).location()))
          .append(" (행 ID " + index + ")");
    write(
        dir.resolve("candidates.json"),
        JSON.writerWithDefaultPrettyPrinter().writeValueAsString(filtered));
    if (kg != null)
      write(dir.resolve("kg.json"), JSON.writerWithDefaultPrettyPrinter().writeValueAsString(kg));
    write(dir.resolve("draft.ttl"), draft.ttl());
    write(dir.resolve("review.md"), md.toString());
    Path marker = dir.resolve(".model.tmp");
    write(
        marker,
        JSON.writeValueAsString(
            Map.of(
                "base",
                base(namespace),
                "source",
                source,
                "conversation",
                provider.equals("conversation"))));
    // The UI opens only a fully written model. Failed writes must not seed the cache.
    Files.move(marker, dir.resolve("model.json"));
    if (run != null) run.finish(dir, rows, namespace, proposals, provider);
    return Map.of(
        "candidates",
        i,
        "missed",
        review.missed().size(),
        "review",
        dir.resolve("review.md").toString());
  }

  @Command(name = "kg-export", description = "프로젝트 KG와 연결한 온톨로지를 Turtle로 내보내기")
  void kgExport(@Parameters(index = "0") Path folder, @Parameters(index = "1") Path output)
      throws Exception {
    try (var index = new KgIndex(folder)) {
      json(index.export(output));
    }
  }

  @Command(name = "kg-import", description = "AI 온톨로지에 대용량 프로젝트 KG 연결")
  void kgImport(@Parameters(index = "0") Path folder, @Parameters(index = "1") Path file)
      throws Exception {
    var draft = Draft.load(folder, null);
    var schema = draft.build(draft.original().stream().map(v -> v.select(true)).toList());
    try (var in = Files.newInputStream(file)) {
      json(
          KgIndex.load(
              folder, in, draft.base(), schema.ttl(), file.getFileName().toString(), null));
    }
  }

  @Command(name = "export", description = "검토표 또는 승인 번호로 TTL 생성", mixinStandardHelpOptions = true)
  void export(
      @Parameters(index = "0") Path dir,
      @Parameters(index = "1") Path output,
      @Parameters(index = "2", defaultValue = "checked") String selection,
      @Option(names = "--base") String namespace,
      @Option(names = "--edited") Path edited)
      throws Exception {
    var draft = Draft.load(dir, namespace);
    var facts = edited == null ? draft.original() : candidates(edited);
    Set<String> keys = new HashSet<>();
    if (selection.equals("checked")) {
      var match =
          Pattern.compile("(?m)^- \\[[xX]\\] \\*\\*(C\\d+)\\*\\*")
              .matcher(Files.readString(dir.resolve("review.md")));
      while (match.find()) keys.add(match.group(1));
    } else keys.addAll(Arrays.asList(selection.split(",")));
    int approved = keys.size();
    var selected = new ArrayList<Candidate>();
    for (int i = 0; i < facts.size(); i++)
      selected.add(facts.get(i).select(keys.remove("C" + (i + 1))));
    if (!keys.isEmpty() || approved == 0) throw new IllegalArgumentException("승인할 후보 번호를 확인하세요.");
    Merge m = draft.build(selected);
    write(output, m.ttl());
    json(Map.of("approved", approved, "added", m.added(), "output", output.toString()));
  }

  @Command(name = "reason", description = "HermiT 일관성·추론 결과 JSON")
  void reason(@Parameters Path model) throws Exception {
    json(ENGINE.reason(Files.readString(model)));
  }

  @Command(name = "explain", description = "모순을 설명하는 공리 집합")
  void explain(@Parameters Path model, @Option(names = "--class") String iri) throws Exception {
    json(ENGINE.explain(Files.readString(model), iri));
  }

  @Command(name = "validate", description = "SHACL Core 검증")
  void validate(@Parameters(index = "0") Path model, @Parameters(index = "1") Path shapes)
      throws Exception {
    json(ENGINE.validate(Files.readString(model), Files.readString(shapes)));
  }

  @Command(name = "query", description = "ARQ SELECT 실행")
  void query(@Parameters Path model, @Option(names = "--sparql", required = true) String query)
      throws Exception {
    System.out.println(ENGINE.select(Files.readString(model), query));
  }

  @Command(name = "ui", description = "Ontology Studio 데스크톱 패널 실행", mixinStandardHelpOptions = true)
  void ui(
      @Option(names = "--port", defaultValue = "8080") int port,
      @Option(names = "--review") Path review,
      @Option(names = "--model") Path model,
      @Option(names = "--conversation", description = "현재 Codex 대화로 생성 요청 전달") boolean conversation,
      @Option(names = "--claude", description = "Claude Desktop Code의 현재 대화에서 생성하고 CLI 자동 전환 차단")
          boolean claude,
      @Option(names = "--self-test", description = "AI 연결 없이 카페 예시 답안으로 기능 테스트") boolean selfTest,
      @Option(names = "--preview-host", description = "Codex 비공개 HTTP 미리보기의 정확한 호스트")
          String previewHost,
      @Option(names = "--base") String namespace)
      throws Exception {
    if (selfTest && (model != null || review != null && Files.exists(review)))
      throw new IllegalArgumentException("기능 테스트에는 새 검토 폴더를 사용하세요.");
    new Editor(conversation, claude, previewHost).start(port, review, model, namespace, selfTest);
  }
}
