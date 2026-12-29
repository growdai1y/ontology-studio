package studio.onto;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.apache.jena.query.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.shacl.*;
import org.apache.jena.sparql.syntax.*;
import org.apache.jena.tdb2.TDB2Factory;
import org.apache.jena.vocabulary.*;

/** Stateless API. Each call owns its temporary models and reasoner. */
public final class OntologyEngine {
  public static final String DEFAULT_BASE = "https://example.org/generated#";

  public record Row(String file, String location, List<String> cells) {}

  public record Evidence(String file, String location, String origin, String line) {}

  public record Candidate(
      String kind,
      String subject,
      String name,
      String object,
      String description,
      List<Evidence> evidence,
      boolean selected) {
    public Candidate select(boolean value) {
      return new Candidate(kind, subject, name, object, description, evidence, value);
    }
  }

  public record Suggestion(int row, String kind, String subject, String name, String object) {}

  public record Review(List<Candidate> facts, List<Integer> missed, List<String> snippets) {}

  public record Merge(String ttl, long added, Set<String> linked, Set<String> impact) {}

  public record Validation(boolean conforms, List<List<String>> rows, String report) {}

  public List<Row> read(Path file) throws Exception {
    if (!Files.isRegularFile(file) || Files.size(file) > 10485760)
      throw new IOException("10 MiB 이하 일반 파일만 지원합니다.");
    try (var in = Files.newInputStream(file)) {
      return read(file.getFileName().toString(), in.readNBytes(10485761));
    }
  }

  public List<Row> read(String filename, byte[] input) throws Exception {
    if (input.length > 10485760) throw new IOException("10 MiB 초과");
    var doc = new Documents(filename);
    doc.parse(filename.substring(filename.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT), input);
    if (doc.records.isEmpty()) throw new IOException("본문이 없습니다. 스캔본은 OCR이 필요합니다.");
    return List.copyOf(doc.records);
  }

  public Review extract(List<Row> rows) {
    return extract(rows, List.of());
  }

  public Review extract(List<Row> rows, List<Suggestion> suggestions) {
    return extract(rows, suggestions, false);
  }

  /** Only grounded AI proposals enter the draft. Rules can supply matching descriptions. */
  public Review design(List<Row> rows, List<Suggestion> suggestions) {
    return extract(rows, suggestions, true);
  }

  private Review extract(List<Row> rows, List<Suggestion> suggestions, boolean aiOnly) {
    if (rows.size() > 5000
        || suggestions.size() > 500
        || rows.stream().flatMap(r -> r.cells().stream()).mapToLong(String::length).sum() > 500000)
      throw new IllegalArgumentException("문서 또는 후보 한도 초과");
    return new Extraction(rows).run(suggestions, aiOnly);
  }

  public Merge merge(String ttl, String base, List<Candidate> candidates, boolean includeEvidence) {
    if (!base.matches("https?://[^\\s<>]+[#/]") || URI.create(base).getHost() == null)
      throw new IllegalArgumentException("기본 IRI는 HTTP(S) 주소이며 # 또는 /로 끝나야 합니다.");
    if (candidates.size() > 500) throw new IllegalArgumentException("후보 500개 초과");
    return new Merger(model(ttl), base, includeEvidence).apply(candidates);
  }

  static Model model(String ttl) {
    return RDFParser.fromString(ttl).lang(Lang.TURTLE).base(DEFAULT_BASE).toModel();
  }

  static String encode(Model model) {
    var out = new ByteArrayOutputStream();
    RDFDataMgr.write(out, model, Lang.NTRIPLES);
    return out.toString(StandardCharsets.UTF_8);
  }

  private static void local(Model model) {
    if (model.contains(null, OWL.imports))
      throw new IllegalArgumentException("Imports에서 참조 모델을 먼저 병합하세요.");
  }

  public Map<String, Object> reason(String ttl) throws Exception {
    return run(ttl, null);
  }

  public List<String> explain(String ttl, String classIri) throws Exception {
    var result = run(ttl, Objects.requireNonNullElse(classIri, ""));
    return ((List<?>) result.get("axioms")).stream().map(Object::toString).toList();
  }

  private Map<String, Object> run(String ttl, String target) throws Exception {
    var m = model(ttl);
    local(m);
    var job = new Reason();
    job.run(encode(m), target);
    if (job.result.containsKey("error"))
      throw new IllegalArgumentException(job.result.get("error").toString());
    if (target == null) {
      var extra = ModelFactory.createDefaultModel();
      job.rows.removeIf(
          row -> {
            var s = m.createResource(row.get(0));
            var p = m.createProperty(row.get(1));
            var b = m.createResource(row.get(2));
            if (m.contains(s, p, b)) return true;
            extra.add(s, p, b);
            return false;
          });
      job.result.put("extra", encode(extra));
    }
    return job.result;
  }

  private static String value(RDFNode n) {
    return n.isURIResource()
        ? n.asResource().getURI()
        : n.isLiteral() ? n.asLiteral().getLexicalForm() : n.toString();
  }

  public Validation validate(String ttl, String shapesText) {
    String ns = "http://www.w3.org/ns/shacl#";
    var data = model(ttl);
    local(data);
    var shapes = model(shapesText);
    local(shapes);
    boolean target = false;
    for (var st : shapes.listStatements().toList()) {
      String p = st.getPredicate().getURI();
      if (p.startsWith(ns)
          && Set.of("targetNode", "targetClass", "targetObjectsOf", "targetSubjectsOf")
              .contains(p.substring(ns.length()))) target = true;
      for (String iri : List.of(p, value(st.getObject())))
        if (iri.startsWith(ns)
            && iri.substring(ns.length())
                .matches(
                    "(?:sparql|select|ask|construct|js|SPARQL|JS|validator|nodeValidator|propertyValidator|rule|target$).*"))
          throw new IllegalArgumentException("SHACL Core만 지원합니다.");
    }
    if (!target) throw new IllegalArgumentException("명시된 SHACL 검증 대상이 필요합니다.");
    var report = ShaclValidator.get().validate(Shapes.parse(shapes.getGraph()), data.getGraph());
    var m = report.getModel();
    var rows = new ArrayList<List<String>>();
    for (var n : m.listObjectsOfProperty(m.createProperty(ns + "result")).toList()) {
      var row = new ArrayList<String>();
      for (String field :
          List.of(
              "focusNode",
              "resultPath",
              "resultSeverity",
              "sourceConstraintComponent",
              "resultMessage")) {
        var terms = m.listObjectsOfProperty(n.asResource(), m.createProperty(ns + field)).toList();
        row.add(String.join(" · ", terms.stream().map(OntologyEngine::value).toList()));
      }
      rows.add(row);
    }
    return new Validation(report.conforms(), rows, encode(m));
  }

  /** Execute a read-only SELECT over the supplied graph, returning SPARQL Results JSON. */
  public String select(String ttl, String sparql) {
    var query = QueryFactory.create(sparql);
    if (!query.isSelectType() || query.hasDatasetDescription())
      throw new IllegalArgumentException("로컬 SELECT만 지원합니다.");
    ElementWalker.walk(
        query.getQueryPattern(),
        new ElementVisitorBase() {
          @Override
          public void visit(ElementService element) {
            throw new IllegalArgumentException("SERVICE는 지원하지 않습니다.");
          }
        });
    if (!query.hasLimit() || query.getLimit() > 10000) query.setLimit(10000);
    try (var exec =
        QueryExecution.model(model(ttl))
            .set(ARQ.httpServiceAllowed, false)
            .query(query)
            .timeout(20, java.util.concurrent.TimeUnit.SECONDS)
            .build()) {
      var out = new ByteArrayOutputStream();
      ResultSetFormatter.outputAsJSON(out, exec.execSelect());
      return out.toString(StandardCharsets.UTF_8);
    }
  }

  public void replaceGraph(Path directory, String graph, String ttl) {
    if (!URI.create(graph).isAbsolute()) throw new IllegalArgumentException("절대 그래프 IRI 필요");
    var m = model(ttl);
    var db = TDB2Factory.connectDataset(directory.toString());
    try {
      db.executeWrite(() -> db.replaceNamedModel(graph, m));
    } finally {
      db.close();
    }
  }

  public String readGraph(Path directory, String graph) {
    var db = TDB2Factory.connectDataset(directory.toString());
    try {
      return db.calculateRead(() -> encode(db.getNamedModel(graph)));
    } finally {
      db.close();
    }
  }
}
