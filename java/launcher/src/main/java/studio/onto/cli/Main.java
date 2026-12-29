package studio.onto.cli;

import static studio.onto.OntologyEngine.*;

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
    version = "1.0.0",
    description = "Onto Studio · OWL 문서 분석, 검토, 검증, 편집")
public final class Main implements Runnable {
  static final ObjectMapper JSON =
      new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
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

  @Command(name = "prepare", description = "문서에서 후보와 검토표 생성", mixinStandardHelpOptions = true)
  void prepare(
      @Parameters(index = "0") Path dir,
      @Parameters(index = "1..", arity = "1..10") List<Path> files,
      @Option(names = "--facts") Path suggestions,
      @Option(names = "--base") String namespace)
      throws Exception {
    var rows = new ArrayList<Row>();
    var names = new HashSet<String>();
    for (var file : files) {
      if (!names.add(file.getFileName().toString())) throw new IllegalArgumentException("파일명 중복");
      rows.addAll(ENGINE.read(file));
      if (rows.size() > 5000) throw new IllegalArgumentException("5,000행 초과");
    }
    var ai =
        suggestions == null
            ? List.<Suggestion>of()
            : Arrays.asList(
                JSON.treeToValue(
                    JSON.readTree(suggestions.toFile()).required("facts"), Suggestion[].class));
    var review = ENGINE.extract(rows, ai);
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
                            .map(e -> new Evidence(e.file(), e.location(), e.origin(), ""))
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
    var md =
        new StringBuilder(
            "# 온톨로지 검토표\n\n후보 "
                + filtered.size()
                + "건 · 미추출 "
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
    md.append("\n## 미추출 위치\n");
    for (int index : review.missed())
      md.append("\n- ")
          .append(safe(rows.get(index).file() + " · " + rows.get(index).location()))
          .append(" (행 ID " + index + ")");
    Files.createDirectory(dir);
    write(
        dir.resolve("candidates.json"),
        JSON.writerWithDefaultPrettyPrinter().writeValueAsString(filtered));
    write(
        dir.resolve("snippets.json"),
        JSON.writerWithDefaultPrettyPrinter().writeValueAsString(snippets));
    String warning = "";
    try {
      if (!filtered.isEmpty())
        write(
            dir.resolve("draft.ttl"),
            ENGINE
                .merge(
                    "", base(namespace), filtered.stream().map(c -> c.select(true)).toList(), false)
                .ttl());
    } catch (IllegalArgumentException ex) {
      warning = ex.getMessage();
      md.append("\n\n초안 생성 보류 · " + safe(warning));
    }
    write(dir.resolve("review.md"), md.toString());
    json(
        Map.of(
            "candidates",
            i,
            "missed",
            review.missed().size(),
            "review",
            dir.resolve("review.md").toString(),
            "warning",
            warning));
  }

  @Command(name = "export", description = "검토표 또는 승인 번호로 TTL 생성", mixinStandardHelpOptions = true)
  void export(
      @Parameters(index = "0") Path dir,
      @Parameters(index = "1") Path output,
      @Parameters(index = "2", defaultValue = "checked") String selection,
      @Parameters(index = "3", arity = "0..1") Path existing,
      @Option(names = "--base") String namespace,
      @Option(names = "--edited") Path edited)
      throws Exception {
    var facts = candidates(edited == null ? dir.resolve("candidates.json") : edited);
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
      if (keys.remove("C" + (i + 1))) selected.add(facts.get(i).select(true));
    if (!keys.isEmpty() || approved == 0) throw new IllegalArgumentException("승인할 후보 번호를 확인하세요.");
    Merge m =
        ENGINE.merge(
            existing == null ? "" : Files.readString(existing), base(namespace), selected, false);
    if (!m.impact().isEmpty())
      throw new IllegalArgumentException("기존 속성에 전역 제약이 추가됩니다. 이름을 구분하세요. " + m.impact());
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

  @Command(name = "ui", description = "루프백에 편집 UI 제공", mixinStandardHelpOptions = true)
  void ui(
      @Option(names = "--port", defaultValue = "8080") int port,
      @Option(names = "--review") Path review,
      @Option(names = "--model") Path model,
      @Option(names = "--base") String namespace)
      throws Exception {
    new Editor().start(port, review, model, base(namespace));
  }
}
