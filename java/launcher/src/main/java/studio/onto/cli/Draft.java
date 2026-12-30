package studio.onto.cli;

import static studio.onto.OntologyEngine.*;
import static studio.onto.cli.Main.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.util.*;
import org.apache.jena.riot.*;

/** The original AI rows are immutable. Corrections keep their position, kind and source. */
record Draft(
    String base, List<Candidate> original, KnowledgeGraph kg, Map<Integer, JsonNode> kgSources) {
  static Draft load(Path folder, String namespace) throws Exception {
    var metadata = folder.resolve("model.json");
    if (!Files.isRegularFile(metadata))
      throw new IllegalArgumentException("AI 초안이 필요합니다. 대화에서 전체 모델을 설계한 뒤 --facts로 준비하세요.");
    var details = JSON.readTree(metadata.toFile());
    var base = details.required("base").asText();
    String expected =
        details.path("conversation").asBoolean()
                && details.path("source").asText().equals("practice")
            ? "AI"
            : origin(details.path("source").asText());
    if (namespace != null && !namespace.equals(base))
      throw new IllegalArgumentException("AI 초안의 기본 IRI와 다릅니다.");
    var facts = candidates(folder.resolve("candidates.json"));
    if (facts.isEmpty()
        || facts.stream()
            .anyMatch(
                c ->
                    c.evidence() == null
                        || c.evidence().isEmpty()
                        || c.evidence().stream().anyMatch(e -> !expected.equals(e.origin()))))
      throw new IllegalArgumentException("원문 근거가 있는 AI 초안이 필요합니다.");
    var file = folder.resolve("kg.json");
    var kg = Files.exists(file) ? KnowledgeGraph.read(JSON.readTree(file.toFile())) : null;
    Map<Integer, JsonNode> sources =
        kg == null
            ? Map.of()
            : kg.evidence(
                details.path("source").asText(),
                JSON.readTree(folder.resolve("snippets.json").toFile()));
    var draft = new Draft(base, facts, kg, sources);
    draft.verify(
        folder.resolve("draft.ttl"), facts.stream().map(c -> c.select(true)).toList(), null);
    return draft;
  }

  Merge build(List<Candidate> rows, KnowledgeGraph edited) {
    var schema = build(rows);
    return edited == null ? schema : edited.attach(schema, base, kg, kgSources);
  }

  void verify(Path file, List<Candidate> rows, KnowledgeGraph edited) throws Exception {
    var generated = RDFParser.fromString(build(rows, edited).ttl()).lang(Lang.TURTLE).toModel();
    var saved = RDFParser.fromString(Files.readString(file)).lang(Lang.TURTLE).toModel();
    if (!generated.isIsomorphicWith(saved))
      throw new IllegalArgumentException("검토 기록과 모델이 일치하지 않습니다.");
  }

  Merge build(List<Candidate> rows) {
    if (rows.size() != original.size() || rows.stream().noneMatch(Candidate::selected))
      throw new IllegalArgumentException("AI 초안에서 승인할 항목을 선택하세요.");
    var allowed = new HashSet<String>();
    for (int i = 0; i < rows.size(); i++) {
      var initial = original.get(i);
      if ("class".equals(initial.kind())) allowed.add(rows.get(i).name());
      else {
        allowed.add(initial.subject());
        if (!"data".equals(initial.kind())) allowed.add(initial.object());
      }
    }
    var revisions = new ArrayList<Candidate>();
    for (int i = 0; i < rows.size(); i++) {
      var row = rows.get(i);
      var initial = original.get(i);
      if (!initial.kind().equals(row.kind()) || !initial.evidence().equals(row.evidence()))
        throw new IllegalArgumentException("AI 후보의 유형과 출처는 변경할 수 없습니다.");
      if (!"class".equals(row.kind())
          && (!allowed.contains(row.subject())
              || !"data".equals(row.kind()) && !allowed.contains(row.object())))
        throw new IllegalArgumentException("AI 모델에 있는 클래스만 연결할 수 있습니다.");
      if (initial.select(row.selected()).equals(row)) {
        revisions.add(row);
        continue;
      }
      var origin =
          initial.evidence().getFirst().origin()
              + " 제안 ("
              + String.join(
                  " → ",
                  List.of(initial.subject(), initial.name(), initial.object()).stream()
                      .filter(t -> !t.isBlank())
                      .toList())
              + ") · 사용자 수정";
      var evidence =
          initial.evidence().stream()
              .map(e -> new Evidence(e.file(), e.location(), origin, ""))
              .toList();
      revisions.add(
          new Candidate(
              row.kind(),
              row.subject(),
              row.name(),
              row.object(),
              row.description(),
              evidence,
              row.selected()));
    }
    return ENGINE.merge("", base, revisions, false);
  }
}
