package studio.onto.cli;

import static java.nio.charset.StandardCharsets.UTF_8;
import static studio.onto.cli.Main.*;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.IntStream;
import studio.onto.OntologyEngine.Suggestion;

/** Batch selected excerpts into ephemeral, read-only Codex requests. Only numbered excerpts go to the model. */
final class Codex {
  static byte[] resource(String name) throws IOException {
    try (var stream = Objects.requireNonNull(Codex.class.getResourceAsStream("/" + name))) {
      return stream.readAllBytes();
    }
  }

  private static String binary() {
    String configured = System.getenv("ONTO_CODEX_BIN");
    if (configured != null && !configured.isBlank())
      return Path.of(configured).toAbsolutePath().toString();
    String home = System.getProperty("user.home");
    for (String file :
        List.of(
            "/Applications/Codex.app/Contents/Resources/codex",
            home + "/Applications/Codex.app/Contents/Resources/codex",
            home + "/.local/bin/codex",
            "/opt/homebrew/bin/codex",
            "/usr/local/bin/codex")) if (Files.isExecutable(Path.of(file))) return file;
    return "codex";
  }

  // These bound one model request, not the number of documents or selected rows.
  private static final int BATCH_ROWS = 300;
  private static final int BATCH_CHARS = 50_000;

  private record Batch(List<String> texts, List<Integer> rows) {}

  private static int boundary(String text, int start) {
    int end = start + BATCH_CHARS;
    if (text.length() <= end) return text.length();
    // Prefer sentence boundaries, then word boundaries. Never split a surrogate pair.
    int space = -1;
    for (int i = end; i > start + BATCH_CHARS / 2; i--) {
      char ch = text.charAt(i - 1);
      if ("!?。！？\n".indexOf(ch) >= 0 || ch == '.' && Character.isWhitespace(text.charAt(i)))
        return i;
      if (space < 0 && Character.isWhitespace(ch)) space = i;
    }
    if (space > 0) return space;
    return Character.isHighSurrogate(text.charAt(end - 1)) ? end - 1 : end;
  }

  private static List<Batch> batches(List<String> texts, List<Integer> indices) {
    var result = new ArrayList<Batch>();
    var batch = new Batch(new ArrayList<>(), new ArrayList<>());
    int chars = 0;
    for (int i = 0; i < texts.size(); i++) {
      String text = texts.get(i);
      for (int start = 0; start < text.length(); ) {
        int end = boundary(text, start);
        String part = text.substring(start, end);
        start = end;
        if (part.isBlank()) continue;
        if (batch.texts.size() == BATCH_ROWS || chars + part.length() > BATCH_CHARS) {
          result.add(batch);
          batch = new Batch(new ArrayList<>(), new ArrayList<>());
          chars = 0;
        }
        batch.texts.add(part);
        batch.rows.add(indices.get(i));
        chars += part.length();
      }
    }
    if (!batch.texts.isEmpty()) result.add(batch);
    return result;
  }

  static Proposals design(List<String> texts, List<Integer> indices) throws Exception {
    var batches = batches(texts, indices);
    var facts = new LinkedHashSet<Suggestion>();
    var graph = new KnowledgeGraph.Combiner();
    for (int i = 0; i < batches.size(); i++) {
      if (Thread.interrupted()) throw new InterruptedException();
      var batch = batches.get(i);
      try {
        var result = request(batch.texts, batch.rows);
        graph.add(result.kg());
        facts.addAll(result.facts());
      } catch (IOException | IllegalArgumentException error) {
        if (batches.size() == 1) throw error;
        throw new IOException(
            "Codex 분할 분석 " + (i + 1) + "/" + batches.size() + " 실패 · " + error.getMessage(),
            error);
      }
    }
    return new Proposals(List.copyOf(facts), graph.finish());
  }

  private static Proposals request(List<String> texts, List<Integer> indices) throws Exception {
    var numbered =
        IntStream.range(0, texts.size())
            .mapToObj(i -> Map.of("row", i, "text", texts.get(i)))
            .toList();
    String prompt =
        new String(resource("codex-prompt.txt"), UTF_8) + "\n" + JSON.writeValueAsString(numbered);
    Path tmp = Files.createTempDirectory("ontology-codex-");
    Path schema = tmp.resolve("schema.json");
    Process child = null;
    try {
      Files.write(schema, resource("codex-schema.json"));
      try {
        child =
            new ProcessBuilder(
                    binary(),
                    "exec",
                    "--skip-git-repo-check",
                    "--ephemeral",
                    "--ignore-user-config",
                    "--sandbox",
                    "read-only",
                    "-c",
                    "web_search=\"disabled\"",
                    "-c",
                    "features.shell_tool=false",
                    "-c",
                    "features.apps=false",
                    "-c",
                    "features.multi_agent=false",
                    "--output-schema",
                    schema.toString(),
                    "--color",
                    "never",
                    "-")
                .directory(tmp.toFile())
                .start();
      } catch (IOException e) {
        throw new IOException("Codex CLI를 찾을 수 없습니다. 설치 후 다시 열거나 ONTO_CODEX_BIN에 실행 파일 경로를 지정하세요.");
      }
      final Process process = child;
      try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
        var out = executor.submit(() -> process.getInputStream().readAllBytes());
        var err =
            executor.submit(
                () -> {
                  try (var stream = process.getErrorStream()) {
                    var message = new String(stream.readNBytes(64 * 1024), UTF_8);
                    stream.transferTo(OutputStream.nullOutputStream());
                    return message;
                  }
                });
        var input =
            executor.submit(
                () -> {
                  try (var sink = process.getOutputStream()) {
                    sink.write(prompt.getBytes(UTF_8));
                  }
                  return true;
                });
        boolean finished;
        try {
          finished = process.waitFor(180, TimeUnit.SECONDS);
        } catch (InterruptedException cancelled) {
          stop(process);
          throw cancelled;
        }
        if (!finished) {
          stop(process);
          throw new IOException("Codex 응답 시간이 3분을 넘었습니다. 분석할 행을 줄여 다시 시도하세요.");
        }
        if (process.exitValue() != 0) {
          String error = err.get(5, TimeUnit.SECONDS).toLowerCase(Locale.ROOT);
          if (error.contains("read-only file system") && error.contains("failed to initialize"))
            throw new IOException("Codex CLI가 읽기 전용 환경에서 시작되지 않았습니다. 현재 Codex 대화에서 이어가세요.");
          if (error.contains("access token could not be refreshed")
              || error.contains("401 unauthorized"))
            throw new IOException(
                "Codex CLI 인증이 만료되었습니다. 현재 대화에서 이어가거나 터미널에서 codex login 후 다시 시도하세요.");
          if (error.matches("(?s).*(login|sign in|401|authentication|access token|not logged).*"))
            throw new IOException("Codex 인증을 확인하세요. 터미널에서 codex login 후 다시 시도하세요.");
          throw new IOException("Codex를 실행하지 못했습니다. CLI 버전과 로그인, 네트워크를 확인하세요.");
        }
        input.get();
        try {
          var response =
              JSON.reader()
                  .with(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                  .readTree(out.get(5, TimeUnit.SECONDS));
          var facts = response.required("facts");
          if (!facts.isArray()) throw new IllegalArgumentException();
          var suggestions = new ArrayList<Suggestion>();
          for (var fact : facts) {
            if (!fact.path("row").isInt() || !KIND.containsKey(fact.path("kind").asText()))
              throw new IllegalArgumentException();
            var candidate = JSON.treeToValue(fact, Suggestion.class);
            if (candidate.row() < 0 || candidate.row() >= texts.size())
              throw new IllegalArgumentException();
            suggestions.add(
                new Suggestion(
                    indices.get(candidate.row()),
                    candidate.kind(),
                    candidate.subject(),
                    candidate.name(),
                    candidate.object()));
          }
          return new Proposals(suggestions, KnowledgeGraph.read(response.get("kg"), indices));
        } catch (Exception invalid) {
          throw new IOException("Codex 응답의 형식이나 근거 번호를 확인할 수 없습니다. 다시 시도하세요.", invalid);
        }
      }
    } finally {
      if (child != null && child.isAlive()) stop(child);
      Files.deleteIfExists(schema);
      Files.deleteIfExists(tmp);
    }
  }

  private static void stop(Process child) {
    child.descendants().forEach(ProcessHandle::destroyForcibly);
    child.destroyForcibly();
  }
}
