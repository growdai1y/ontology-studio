package studio.onto.cli;

import static studio.onto.cli.Main.JSON;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayOutputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import org.apache.jena.datatypes.TypeMapper;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.vocabulary.*;
import studio.onto.OntologyEngine.Merge;

/** A closed list of individual assertions. No RDF supplied by the client is executed or merged. */
record KnowledgeGraph(
    List<KnowledgeGraph.Individual> nodes,
    List<KnowledgeGraph.Edge> edges,
    List<KnowledgeGraph.Value> values) {
  record Individual(String id, String label, String type, int row) {}

  record Edge(String source, String target, String property, int row) {}

  record Value(String source, String property, String value, int row) {}

  static KnowledgeGraph read(JsonNode input) {
    return read(input, null);
  }

  // CLI evidence numbers refer to the display order, not the original document rows.
  static KnowledgeGraph read(JsonNode input, List<Integer> indices) {
    if (input == null || input.isNull()) return null;
    var nodes = new ArrayList<Individual>();
    var edges = new ArrayList<Edge>();
    var values = new ArrayList<Value>();
    for (String part : List.of("nodes", "edges", "values")) {
      JsonNode items = input.path(part);
      if (!items.isArray()) throw new IllegalArgumentException("KG " + part + " 배열을 확인하세요.");
      for (var item : items) {
        if (!item.path("row").isInt() || item.path("row").asInt() < 0)
          throw new IllegalArgumentException("KG 근거 행 번호를 확인하세요.");
        int row = item.path("row").asInt();
        if (indices != null) row = indices.get(row);
        switch (part) {
          case "nodes" ->
              nodes.add(
                  new Individual(text(item, "id"), text(item, "label"), text(item, "type"), row));
          case "edges" ->
              edges.add(
                  new Edge(
                      text(item, "source"), text(item, "target"), text(item, "property"), row));
          case "values" ->
              values.add(
                  new Value(
                      text(item, "source"), text(item, "property"), text(item, "value"), row));
        }
      }
    }
    if (nodes.isEmpty() && edges.isEmpty() && values.isEmpty()) return null;
    return new KnowledgeGraph(List.copyOf(nodes), List.copyOf(edges), List.copyOf(values));
  }

  /** CLI IDs are scoped to one response. Matching labels alone do not identify the same record. */
  static final class Combiner {
    private final Set<String> used = new HashSet<>();
    private final List<Individual> nodes = new ArrayList<>();
    private final List<Edge> edges = new ArrayList<>();
    private final List<Value> values = new ArrayList<>();
    private int next;

    void add(KnowledgeGraph batch) {
      if (batch == null) return;
      var ids = new HashMap<String, String>();
      for (var n : batch.nodes) {
        String id = n.id;
        while (!used.add(id)) id = "studioNode" + ++next;
        if (ids.put(n.id, id) != null) throw new IllegalArgumentException("KG 개체 ID 중복입니다. " + n.id);
        nodes.add(new Individual(id, n.label, n.type, n.row));
      }
      for (var e : batch.edges)
        edges.add(new Edge(require(ids, e.source), require(ids, e.target), e.property, e.row));
      for (var v : batch.values)
        values.add(new Value(require(ids, v.source), v.property, v.value, v.row));
    }

    KnowledgeGraph finish() {
      return nodes.isEmpty()
          ? null
          : new KnowledgeGraph(List.copyOf(nodes), List.copyOf(edges), List.copyOf(values));
    }
  }

  static String text(JsonNode item, String key) {
    String value = item.path(key).textValue();
    if (value == null
        || value.isBlank()
        || value.length() > (key.equals("value") ? 1500 : 150)
        || value.chars().anyMatch(Character::isISOControl))
      throw new IllegalArgumentException("KG " + key + " 문자열을 확인하세요.");
    return value;
  }

  static KnowledgeGraph practice() throws Exception {
    return read(JSON.readTree(Codex.resource("practice/cafe-kg.json")));
  }

  private static final Pattern NEGATIVE =
      Pattern.compile(
          "않|금지|불가|아니|제외|없[다음는어습]|말아야|못한다|하지 말|(?:^|\\s)(?:안|못)\\s|해선 안|해서는"
              + " 안|불허|(?i:\\b(?:not|never|no)\\b)");

  static void cite(Map<Integer, JsonNode> snippets, int row, String... terms) {
    var snippet = snippets.get(row);
    if (snippet != null) {
      for (String sentence :
          snippet.path("text").asText().split("(?<!\\d)\\.|\\.(?!\\d)|[!?。\\n]")) {
        if (!NEGATIVE.matcher(sentence).find() && Arrays.stream(terms).allMatch(sentence::contains))
          return;
      }
    }
    throw new IllegalArgumentException("KG 근거 행 " + row + "에서 개체나 관계·값의 긍정문을 확인하지 못했습니다.");
  }

  /** Validate the original proposal once. Later edits retain those citations. */
  Map<Integer, JsonNode> evidence(String source, JsonNode snippets) throws Exception {
    if (source.equals("reference") || source.equals("practice")) {
      if (!equals(practice())
          && !equals(read(JSON.readTree(Codex.resource("practice/cafe-kg-v130.json"))))
          && !equals(read(JSON.readTree(Codex.resource("practice/cafe-kg-v120.json")))))
        throw new IllegalArgumentException("연습용 가상 주문 원본이 일치하지 않습니다.");
      return Map.of();
    }
    var texts = new HashMap<Integer, JsonNode>();
    for (var snippet : snippets) {
      int row = snippet.required("row").asInt();
      texts.put(row, snippet);
    }
    var labels = new HashMap<String, String>();
    for (var n : nodes) {
      if (n.label.equals(n.type))
        throw new IllegalArgumentException("KG 개체에는 클래스와 구분되는 이름이 필요합니다.");
      cite(texts, n.row, n.label);
      labels.put(n.id, n.label);
    }
    for (var e : edges) {
      cite(texts, e.row, require(labels, e.source), e.property, require(labels, e.target));
    }
    for (var v : values) {
      cite(texts, v.row, require(labels, v.source), v.value);
    }
    var used = new HashSet<Integer>();
    nodes.forEach(n -> used.add(n.row));
    edges.forEach(e -> used.add(e.row));
    values.forEach(v -> used.add(v.row));
    texts.keySet().retainAll(used);
    return Map.copyOf(texts);
  }

  private static <T> T require(Map<String, T> index, String key) {
    T value = index.get(key);
    if (value == null) throw new IllegalArgumentException("승인한 모델에 없는 KG 항목입니다. " + key);
    return value;
  }

  private static void unchanged(boolean ok) {
    if (!ok) throw new IllegalArgumentException("KG 원안의 개체 ID, 항목 수, 순서와 근거 행을 유지하세요.");
  }

  private static void compatible(Resource type, Resource expected) {
    var queue = new ArrayDeque<Resource>();
    var visited = new HashSet<Resource>();
    queue.add(type);
    while (!queue.isEmpty()) {
      var current = queue.remove();
      if (current.equals(expected)) return;
      if (!visited.add(current)) continue;
      for (var parent : current.listProperties(RDFS.subClassOf).toList())
        queue.add(parent.getResource());
    }
    throw new IllegalArgumentException(
        "KG의 개체 유형이 속성의 정의역 또는 범위와 맞지 않습니다. " + expected.getProperty(RDFS.label).getString());
  }

  private static void assertOnce(Resource start, Property property, RDFNode end) {
    if (start.hasProperty(property, end)) throw new IllegalArgumentException("중복된 KG 관계 또는 값입니다.");
    start.addProperty(property, end);
  }

  private static String origin(Map<Integer, JsonNode> citations, int row, boolean edited) {
    var snippet = citations.get(row);
    String source =
        snippet == null
            ? "연습용 가상 데이터 · 가상주문.txt · " + row + "행"
            : snippet.required("file").asText()
                + " · "
                + snippet.required("location").asText()
                + " · AI";
    return source + (edited ? " · 사용자 수정" : "");
  }

  Merge attach(
      Merge schema, String base, KnowledgeGraph original, Map<Integer, JsonNode> citations) {
    unchanged(
        original != null
            && nodes.size() == original.nodes.size()
            && edges.size() == original.edges.size()
            && values.size() == original.values.size());
    var model = RDFParser.fromString(schema.ttl()).lang(Lang.TURTLE).toModel();
    var classes = new HashMap<String, Resource>();
    var relations = new HashMap<String, Property>();
    var attributes = new HashMap<String, Property>();
    for (var st : model.listStatements(null, RDFS.label, (RDFNode) null).toList()) {
      var entity = st.getSubject();
      if (entity.hasProperty(RDF.type, OWL.Class)) classes.put(st.getString(), entity);
      if (entity.hasProperty(RDF.type, OWL.ObjectProperty))
        relations.put(st.getString(), model.createProperty(entity.getURI()));
      if (entity.hasProperty(RDF.type, OWL.DatatypeProperty))
        attributes.put(st.getString(), model.createProperty(entity.getURI()));
    }
    Property evidence = model.createProperty("urn:onto-studio:sourceEvidence");
    var ids = new HashMap<String, Resource>();
    var types = new HashMap<String, Resource>();
    for (int i = 0; i < nodes.size(); i++) {
      var n = nodes.get(i);
      var old = original.nodes.get(i);
      unchanged(old.id.equals(n.id) && old.row == n.row);
      var type = require(classes, n.type);
      var id =
          model.createResource(
              base
                  + "Individual_"
                  + URLEncoder.encode(n.id, StandardCharsets.UTF_8).replace("+", "%20"));
      if (ids.put(n.id, id) != null || model.containsResource(id))
        throw new IllegalArgumentException("KG 개체 ID 중복입니다. " + n.id);
      types.put(n.id, type);
      id.addProperty(RDF.type, OWL2.NamedIndividual)
          .addProperty(RDF.type, type)
          .addProperty(RDFS.label, model.createLiteral(n.label, "ko"))
          .addProperty(evidence, origin(citations, n.row, !old.equals(n)) + " · 개체 " + n.id);
    }
    for (int i = 0; i < edges.size(); i++) {
      var e = edges.get(i);
      var old = original.edges.get(i);
      unchanged(old.row == e.row);
      var p = require(relations, e.property);
      compatible(require(types, e.source), p.getPropertyResourceValue(RDFS.domain));
      compatible(require(types, e.target), p.getPropertyResourceValue(RDFS.range));
      var from = ids.get(e.source);
      assertOnce(from, p, ids.get(e.target));
      from.addProperty(
          evidence,
          origin(citations, e.row, !old.equals(e)) + " · " + e.property + " → " + e.target);
    }
    for (int i = 0; i < values.size(); i++) {
      var v = values.get(i);
      var old = original.values.get(i);
      unchanged(old.row == v.row);
      var p = require(attributes, v.property);
      compatible(require(types, v.source), p.getPropertyResourceValue(RDFS.domain));
      var dt =
          TypeMapper.getInstance().getTypeByName(p.getPropertyResourceValue(RDFS.range).getURI());
      if (dt == null || !dt.isValid(v.value))
        throw new IllegalArgumentException("KG 속성의 자료형을 확인하세요. " + v.property);
      var from = ids.get(v.source);
      assertOnce(from, p, model.createTypedLiteral(v.value, dt));
      from.addProperty(
          evidence,
          origin(citations, v.row, !old.equals(v)) + " · " + v.property + " → " + v.value);
    }
    var out = new ByteArrayOutputStream();
    RDFDataMgr.write(out, model, Lang.NTRIPLES);
    return new Merge(
        out.toString(StandardCharsets.UTF_8), model.size(), schema.linked(), schema.impact());
  }
}
