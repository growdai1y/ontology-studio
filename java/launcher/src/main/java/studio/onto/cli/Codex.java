package studio.onto.cli;

import static java.nio.charset.StandardCharsets.UTF_8;
import static studio.onto.cli.Main.*;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.IntStream;
import studio.onto.OntologyEngine.Suggestion;

/** One ephemeral, read-only Codex request. Only numbered excerpts go to the model. */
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

  private static String read(InputStream stream) {
    try (stream) {
      return new String(stream.readNBytes(2 * 1024 * 1024), UTF_8);
    } catch (IOException e) {
      return "";
    }
  }

  static Proposals design(List<String> texts, List<Integer> indices) throws Exception {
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
        var out = executor.submit(() -> read(process.getInputStream()));
        var err = executor.submit(() -> read(process.getErrorStream()));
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
          var response = JSON.readTree(out.get(5, TimeUnit.SECONDS));
          var facts = response.required("facts");
          if (!facts.isArray() || facts.size() > 500) throw new IllegalArgumentException();
          var suggestions = new ArrayList<Suggestion>();
          for (var fact : facts) {
            if (!fact.path("row").isInt() || !KIND.containsKey(fact.path("kind").asText()))
              throw new IllegalArgumentException();
            var candidate = JSON.treeToValue(fact, Suggestion.class);
            if (candidate.row() < 0 || candidate.row() >= texts.size())
              throw new IllegalArgumentException();
            suggestions.add(candidate);
          }
          return new Proposals(suggestions, KnowledgeGraph.read(response.get("kg"), indices));
        } catch (Exception invalid) {
          throw new IOException("Codex 응답의 형식이나 근거 번호를 확인할 수 없습니다. 다시 시도하세요.");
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
