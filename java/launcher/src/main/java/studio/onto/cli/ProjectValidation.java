package studio.onto.cli;

import static studio.onto.cli.Main.JSON;
import static studio.onto.cli.ProjectStore.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.apache.jena.graph.Node;
import org.apache.jena.query.Dataset;
import org.apache.jena.query.ReadWrite;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.shacl.ShaclValidator;
import org.apache.jena.shacl.Shapes;
import org.apache.jena.shacl.validation.VLib;
import studio.onto.OntologyEngine;

/** A project check never sends the dataset through the browser or the OWL reasoner. */
final class ProjectValidation {
  private static final String DEFAULT_SHAPES =
      """
      @prefix sh: <http://www.w3.org/ns/shacl#> .
      @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      [] a sh:NodeShape ; sh:targetClass owl:NamedIndividual ;
        sh:property [ sh:path rdfs:label ; sh:minCount 1 ] .
      """;
  private static final String DEFAULT_ASK =
      "ASK { ?s a <http://www.w3.org/2002/07/owl#NamedIndividual> }";
  private static final Map<String, String> GRAPHS =
      Map.of("ontology", ONT, "data", DATA, "inferred", INFERRED, "shapes", SHAPES);
  private static final Map<String, Object> SCOPE =
      Map.of(
          "owl",
          List.of(ONT),
          "shacl",
          List.of(ONT, DATA),
          "ask",
          List.of(ONT, DATA),
          "model",
          List.of(ONT, DATA),
          "excluded",
          List.of(PROV, INFERRED, SHAPES));

  private static String option(JsonNode data, String name, String fallback) {
    var value = data.get(name);
    if (value == null || value.isNull()) return fallback;
    if (!value.isTextual()) throw new IllegalArgumentException(name + " 문자열을 확인하세요.");
    return value.asText().isBlank() ? fallback : value.asText();
  }

  static Object run(KgIndex k, JsonNode data, boolean view) throws Exception {
    String graph = GRAPHS.get(option(data, "graph", "data"));
    if (graph == null) throw new IOException("프로젝트 그래프 이름을 확인하세요.");
    if (view && data.path("release").asBoolean()) throw new IOException("조회 중에는 저장할 수 없습니다.");
    var tmp = Files.createTempDirectory("studio-project-");
    try {
      Files.writeString(tmp.resolve("graph"), graph);
      if (view) {
        var skip = data.path("offset");
        if (!skip.isMissingNode()
            && (!skip.isIntegralNumber() || !skip.canConvertToLong() || skip.longValue() < 0))
          throw new IOException("조회 시작 위치를 확인하세요.");
        long offset = skip.asLong(0);
        var answer = LocalValidation.probe(tmp, true, k.store.tdb, offset);
        var rows = answer.required("results").required("bindings");
        long count = Long.parseLong(Files.readString(tmp.resolve("count")));
        if (rows.size() != Math.min(100, Math.max(0, count - offset)))
          throw new IOException("프로젝트 트리플 조회 건수가 일치하지 않습니다.");
        return Map.of(
            "rows", rows, "count", count, "offset", offset, "checkedAt", Instant.now().toString());
      }
      String ask = option(data, "ask", DEFAULT_ASK);
      String shapes = option(data, "shapes", DEFAULT_SHAPES);
      Files.writeString(tmp.resolve("test.rq"), ask);
      // Apply the same local-only SHACL Core restrictions as the desktop validator.
      // Only the report on the real ONT + DATA union determines conformance.
      Main.ENGINE.validate("", shapes);
      var shapeModel =
          RDFParser.fromString(shapes)
              .lang(Lang.TURTLE)
              .base(OntologyEngine.DEFAULT_BASE)
              .toModel();
      var rules = Shapes.parse(shapeModel.getGraph());
      String version = k.store.version;
      LocalValidation.checkOntology(k.ttl);
      long count =
          k.store.transaction(
              ReadWrite.READ,
              ds -> {
                verify(ds, version);
                var ontology = ds.getNamedModel(ONT);
                var records = ds.getNamedModel(DATA);
                var union = ModelFactory.createUnion(ontology, records).getGraph();
                if (rules.getTargetShapes().stream()
                    .noneMatch(
                        shape -> !shape.deactivated() && !VLib.focusNodes(union, shape).isEmpty()))
                  throw new IOException("SHACL 검증 대상이 없습니다. 대상 클래스와 속성을 확인하세요.");
                var report = ShaclValidator.get().validate(rules, union);
                if (!report.conforms()) {
                  var first = report.getEntries().iterator().next();
                  throw new IOException(
                      "SHACL 위반 "
                          + report.getEntries().size()
                          + "건 · "
                          + source(k, first.focusNode())
                          + " · "
                          + first.message());
                }
                return ontology.size() + records.size();
              });
      // The editor holds the project lock. Release the JVM's TDB2 handle before
      // launching the isolated Fuseki process on the same directory.
      var answer = LocalValidation.probe(tmp, false, k.store.tdb, 0);
      if (!answer.required("boolean").asBoolean())
        throw new IOException("SPARQL 기대 결과 불일치 (ASK = false)");
      var report = new LinkedHashMap<String, Object>();
      report.put("triples", count);
      report.put("checkedAt", Instant.now().toString());
      report.put("revision", version);
      report.put("scope", SCOPE);
      report.put("consistent", true);
      report.put("shacl", true);
      report.put("ask", true);
      report.put("fuseki", "5.4.0");
      k.store.transaction(
          ReadWrite.WRITE,
          ds -> {
            verify(ds, version);
            ds.replaceNamedModel(SHAPES, shapeModel);
            return null;
          });
      if (data.path("release").asBoolean()) release(k, version, report, shapeModel, ask);
      return report;
    } finally {
      LocalValidation.cleanup(tmp);
    }
  }

  private static void verify(Dataset ds, String version) throws IOException {
    if (version == null || !version.equals(read(ds.getNamedModel(PROV), "revision")))
      throw new IOException("프로젝트가 변경됐습니다. 다시 검증하세요.");
  }

  private static String source(KgIndex k, Node node) throws Exception {
    String prefix = k.base + "Individual_";
    if (node == null || !node.isURI() || !node.getURI().startsWith(prefix))
      return String.valueOf(node);
    String id = URLDecoder.decode(node.getURI().substring(prefix.length()), StandardCharsets.UTF_8);
    try (var sql = k.db.prepareStatement("select label,ref from nodes where id=?")) {
      sql.setString(1, id);
      try (var result = sql.executeQuery()) {
        if (result.next())
          return result.getString(1) + " (" + id + ") · 개체 원본 " + result.getLong(2) + "행";
      }
    }
    return id;
  }

  private static void release(
      KgIndex k, String version, Map<String, Object> report, Model shapes, String ask)
      throws Exception {
    var releases = k.store.folder.toAbsolutePath().resolve("releases");
    if (Files.notExists(releases)) Files.createDirectory(releases);
    if (!Files.isDirectory(releases, LinkOption.NOFOLLOW_LINKS))
      throw new IOException("검증 폴더를 확인하세요.");
    Path stage = Files.createTempDirectory(releases, ".project-");
    try {
      k.store.transaction(
          ReadWrite.READ,
          ds -> {
            verify(ds, version);
            try (var out =
                new BufferedOutputStream(Files.newOutputStream(stage.resolve("model.ttl")))) {
              for (String name : List.of(ONT, DATA))
                RDFDataMgr.write(out, ds.getNamedModel(name), Lang.NTRIPLES);
            }
            return null;
          });
      try (var out = Files.newOutputStream(stage.resolve("shapes.ttl"))) {
        RDFDataMgr.write(out, shapes, Lang.NTRIPLES);
      }
      Files.writeString(stage.resolve("test.rq"), ask);
      JSON.writeValue(stage.resolve("validation-report.json").toFile(), report);
      var hashes = new TreeMap<String, String>();
      for (String file : List.of("model.ttl", "shapes.ttl", "test.rq", "validation-report.json"))
        hashes.put(file, LocalValidation.hash(stage.resolve(file)));
      var manifest = stage.resolve("manifest.json");
      JSON.writeValue(
          manifest.toFile(),
          Map.of(
              "version",
              2,
              "kind",
              "project",
              "revision",
              version,
              "scope",
              SCOPE,
              "sha256",
              hashes));
      String digest = LocalValidation.hash(manifest);
      Path dest = releases.resolve("project-" + UUID.randomUUID());
      Files.move(stage, dest);
      report.put("path", dest.toString());
      report.put("manifest", digest);
    } finally {
      if (Files.exists(stage)) LocalValidation.cleanup(stage);
    }
  }
}
