package studio.onto.cli;

import static studio.onto.OntologyEngine.*;
import static studio.onto.cli.Main.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;

/** Keep only selected content and table headers, preserving local locations for review. */
record Intake(List<Row> rows, List<Integer> indices, List<String> texts) {
  static List<Row> rows(JsonNode data) throws Exception {
    var rows = List.of(JSON.treeToValue(data.required("records"), Row[].class));
    if (rows.isEmpty() || rows.stream().map(Row::file).distinct().count() > 10)
      throw new IllegalArgumentException("산출물 1~10개를 선택하세요.");
    return rows;
  }

  static Intake select(JsonNode data) throws Exception {
    var input = rows(data);
    var preview = ENGINE.design(input, List.of());
    var selected =
        new HashSet<>(List.of(JSON.treeToValue(data.required("selected"), Integer[].class)));
    var headersExcluded = new HashSet<>(preview.missed());
    var rows = new ArrayList<Row>();
    var indices = new ArrayList<Integer>();
    var texts = new ArrayList<String>();
    for (int i = 0; i < input.size(); i++) {
      if (selected.remove(i)) {
        var text = preview.snippets().get(i);
        if (text.isBlank()) throw new IllegalArgumentException("본문이 없는 행입니다.");
        indices.add(rows.size());
        texts.add(text);
        rows.add(input.get(i));
      } else if (!headersExcluded.contains(i)) rows.add(input.get(i));
    }
    if (!selected.isEmpty() || texts.isEmpty()) throw new IllegalArgumentException("분석할 행을 확인하세요.");
    return new Intake(rows, indices, texts);
  }

  static boolean isPractice(List<Row> rows) throws Exception {
    var files = List.of("요구사항정의서.txt", "용어사전.csv", "속성정의서.csv");
    if (!rows.stream()
        .map(Row::file)
        .collect(java.util.stream.Collectors.toSet())
        .equals(Set.copyOf(files))) return false;
    for (var file : files) {
      var expected = ENGINE.read(file, Codex.resource("practice/" + file));
      if (!expected.equals(rows.stream().filter(row -> row.file().equals(file)).toList()))
        return false;
    }
    return true;
  }

  Proposals proposals(boolean reference) throws Exception {
    List<Suggestion> ai;
    List<Integer> mapping = indices;
    KnowledgeGraph kg = null;
    if (reference) {
      if (!isPractice(rows)) throw new IllegalArgumentException("예시 답안은 연습용 산출물 전체에만 적용됩니다.");
      // Reference evidence uses the canonical order even when users reorder the three files.
      var files = List.of("요구사항정의서.txt", "용어사전.csv", "속성정의서.csv");
      mapping =
          indices.stream()
              .sorted(Comparator.comparingInt(i -> files.indexOf(rows.get(i).file())))
              .toList();
      ai =
          List.of(
              JSON.treeToValue(
                  JSON.readTree(Codex.resource("practice/cafe-reference.json")).required("facts"),
                  Suggestion[].class));
    } else {
      if (texts.size() > 300 || texts.stream().mapToInt(String::length).sum() > 50000)
        throw new IllegalArgumentException("한 번에 최대 300행, 5만 자를 선택하세요.");
      var response = Codex.design(texts, indices);
      ai = response.facts();
      kg = response.kg();
    }
    var locations = mapping;
    return new Proposals(
        ai.stream()
            .map(
                v ->
                    new Suggestion(
                        locations.get(v.row()), v.kind(), v.subject(), v.name(), v.object()))
            .distinct()
            .toList(),
        kg);
  }

  void handoff(Path input) throws Exception {
    prepareReview(input, rows, null, null, "conversation");
    write(input.resolve("rows.json"), JSON.writeValueAsString(rows));
  }
}
