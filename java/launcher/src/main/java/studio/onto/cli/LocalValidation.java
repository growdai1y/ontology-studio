package studio.onto.cli;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.apache.jena.riot.*;
import org.apache.jena.shacl.Shapes;
import org.apache.jena.shacl.validation.VLib;
import studio.onto.OntologyEngine;

public class LocalValidation {
  static String hash(Path file) throws Exception {
    var digest = MessageDigest.getInstance("SHA-256");
    try (var in = new java.security.DigestInputStream(Files.newInputStream(file), digest)) {
      in.transferTo(OutputStream.nullOutputStream());
    }
    return HexFormat.of().formatHex(digest.digest());
  }

  static String canonical(String ttl, boolean view) {
    var model =
        RDFParser.fromString(ttl).lang(Lang.TURTLE).base(OntologyEngine.DEFAULT_BASE).toModel();
    if (view && model.size() > 50000) throw new IllegalArgumentException("조회 한도는 50,000개입니다.");
    var buffer =
        new ByteArrayOutputStream() {
          public synchronized void write(byte[] b, int off, int len) {
            if (len > 32 * 1024 * 1024 - count)
              throw new IllegalArgumentException("변환 결과가 32 MiB를 초과합니다.");
            super.write(b, off, len);
          }

          public synchronized void write(int value) {
            if (count >= 32 * 1024 * 1024)
              throw new IllegalArgumentException("변환 결과가 32 MiB를 초과합니다.");
            super.write(value);
          }
        };
    RDFDataMgr.write(buffer, model, Lang.NTRIPLES);
    return buffer.toString(java.nio.charset.StandardCharsets.UTF_8);
  }

  static void validate(String text, String shapes) throws Exception {
    var validation = Main.ENGINE.validate(text, shapes);
    if (!validation.conforms()) throw new IOException("SHACL 위반 " + validation.rows());
    var model = RDFParser.fromString(text).lang(Lang.NTRIPLES).toModel();
    var rules = Shapes.parse(RDFParser.fromString(shapes).lang(Lang.NTRIPLES).toModel().getGraph());
    if (rules.getTargetShapes().stream()
        .noneMatch(
            shape -> !shape.deactivated() && !VLib.focusNodes(model.getGraph(), shape).isEmpty()))
      throw new IOException("SHACL 검증 대상이 없습니다. 대상 클래스와 속성을 확인하세요.");
    checkOntology(text);
  }

  static void checkOntology(String text) throws Exception {
    var result = Main.ENGINE.reason(text);
    if (!Boolean.TRUE.equals(result.get("consistent"))
        || !(result.get("unsatisfiable") instanceof Collection<?> cs)
        || !cs.isEmpty()) throw new IOException("OWL 모순 또는 만족할 수 없는 클래스가 있습니다. 추론 탭을 확인하세요.");
  }

  static Object check(Path folder, byte[] input, String previewHost) throws Exception {
    if (previewHost != null || !Files.isDirectory(folder, LinkOption.NOFOLLOW_LINKS))
      throw new IOException("로컬 검토 폴더에서 실행하세요.");
    JsonNode data = Main.JSON.readTree(input);
    boolean view = data.path("view").asBoolean();
    String text = canonical(data.required("text").asText(), view);
    String shapes = view ? "" : canonical(data.required("shapes").asText(), false);
    String ask = view ? "" : data.required("ask").asText();
    String graph = data.required("graph").asText();
    if (graph.toLowerCase(Locale.ROOT).startsWith("urn:x-arq:")
        || !graph.matches("(https?://|urn:)[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]{1,512}"))
      throw new IOException("그래프 식별자(IRI)를 확인하세요.");
    if (view && data.path("release").asBoolean()) throw new IOException("조회 요청은 저장할 수 없습니다.");
    if (!view) validate(text, shapes);

    Path tmp = Files.createTempDirectory("studio-check-");
    try {
      Files.writeString(tmp.resolve("model.ttl"), text);
      Files.writeString(tmp.resolve("shapes.ttl"), shapes);
      Files.writeString(tmp.resolve("test.rq"), ask);
      Files.writeString(tmp.resolve("graph"), graph);
      var answer = probe(tmp, view, null, 0);
      if (view) {
        var rows = answer.required("results").required("bindings");
        if (rows.size() != Long.parseLong(Files.readString(tmp.resolve("count"))))
          throw new IOException("트리플 수가 일치하지 않습니다.");
        return Map.of("rows", rows, "checkedAt", Instant.now().toString());
      }
      if (!answer.required("boolean").asBoolean())
        throw new IOException("SPARQL 기대 결과 불일치 (ASK = false)");
      long count = Long.parseLong(Files.readString(tmp.resolve("count")));
      var report =
          Map.of(
              "triples",
              count,
              "consistent",
              true,
              "shacl",
              true,
              "ask",
              true,
              "fuseki",
              "5.4.0",
              "checkedAt",
              Instant.now().toString());
      if (!data.path("release").asBoolean()) return report;

      Path releases = folder.toAbsolutePath().resolve("releases");
      if (Files.notExists(releases)) Files.createDirectory(releases);
      if (!Files.isDirectory(releases, LinkOption.NOFOLLOW_LINKS))
        throw new IOException("검증 폴더 확인 필요");
      Path dir = Files.createDirectory(releases.resolve(UUID.randomUUID().toString()));
      Main.JSON.writeValue(tmp.resolve("validation-report.json").toFile(), report);
      Map<String, String> hashes = new TreeMap<>();
      for (String file : List.of("model.ttl", "shapes.ttl", "test.rq", "validation-report.json")) {
        hashes.put(file, hash(tmp.resolve(file)));
        Files.copy(tmp.resolve(file), dir.resolve(file));
      }
      Path manifest = dir.resolve("manifest.json");
      Main.JSON.writeValue(
          manifest.toFile(), Map.of("version", 1, "graph", graph, "sha256", hashes));
      return Map.of("triples", count, "path", dir.toString(), "manifest", hash(manifest));
    } finally {
      cleanup(tmp);
    }
  }

  static void cleanup(Path tmp) throws IOException {
    try (var files = Files.walk(tmp)) {
      for (Path file : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
    }
  }

  static JsonNode probe(Path tmp, boolean view, Path project, long offset) throws Exception {
    try (var in = LocalValidation.class.getResourceAsStream("/validation/Probe.class")) {
      Files.copy(Objects.requireNonNull(in), tmp.resolve("Probe.class"));
    }
    Path server =
        Path.of(System.getProperty("java.class.path"))
            .toAbsolutePath()
            .resolveSibling("fuseki.jar");
    if (!Files.isRegularFile(server, LinkOption.NOFOLLOW_LINKS)
        || !hash(server).equals("f88a891ea9a8c7ad37d6c29d77c61f6548f3b9cd7fafdf891fe99000ed040d99"))
      throw new IOException("Studio 설치 폴더의 fuseki.jar를 확인하세요.");
    String java = ProcessHandle.current().info().command().orElseThrow();
    var command =
        new ArrayList<>(
            List.of(
                java,
                "-cp",
                server.toString() + File.pathSeparator + ".",
                "Probe",
                view ? "view" : "check"));
    if (project != null) {
      if (!Files.isDirectory(project, LinkOption.NOFOLLOW_LINKS))
        throw new IOException("프로젝트 TDB2 경로를 확인하세요.");
      command.add(project.toAbsolutePath().toString());
      command.add(Long.toString(offset));
    }
    var builder =
        new ProcessBuilder(command)
            .directory(tmp.toFile())
            .redirectErrorStream(true)
            .redirectOutput(tmp.resolve("log").toFile());
    Process p = builder.start();
    try {
      if (!p.waitFor(project == null ? 90 : 300, TimeUnit.SECONDS))
        throw new IOException("Fuseki 검증 시간 초과");
      if (p.exitValue() != 0)
        throw new IOException(
            Files.exists(tmp.resolve("failure"))
                ? Files.readString(tmp.resolve("failure"))
                : "로컬 Fuseki 실행 실패");
    } finally {
      if (p.isAlive()) p.destroyForcibly().waitFor();
    }
    return Main.JSON.readTree(tmp.resolve("answer.json").toFile());
  }
}
