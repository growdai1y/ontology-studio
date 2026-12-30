package studio.onto.cli;

import static studio.onto.cli.Main.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import studio.onto.OntologyEngine.Row;

/** A local handoff between the UI JVM and complete. Never write document text into timing. */
final class StudioRun {
  private static final String FILE = "studio-timing.json";
  private ObjectNode state;
  private Path handoff;

  StudioRun(String provider, boolean test) {
    long now = System.currentTimeMillis();
    state =
        JSON.createObjectNode()
            .put("id", UUID.randomUUID().toString())
            .put("provider", provider)
            .put("mode", test ? "test" : "ai")
            .put("stage", "preparing")
            .put("started", now)
            .put("since", now);
    state.putObject("durations");
  }

  private StudioRun(ObjectNode saved, Path file) {
    state = saved;
    handoff = file;
  }

  static StudioRun load(Path dir) {
    Path file = dir.resolve(FILE);
    if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) return null;
    try {
      var s = (ObjectNode) JSON.readTree(file.toFile());
      UUID.fromString(s.required("id").asText());
      if (!s.path("durations").isObject()
          || !s.path("since").isNumber()
          || !Set.of("claude", "conversation", "codex").contains(s.path("provider").asText()))
        return null;
      return new StudioRun(s, file);
    } catch (Exception ignored) {
      return null;
    }
  }

  synchronized JsonNode snapshot() {
    if (handoff != null && !stage().equals("done")) {
      var other = load(handoff.getParent());
      if (other != null
          && other.state.get("id").equals(state.get("id"))
          && other.state.path("since").asLong() >= state.path("since").asLong())
        state = other.state;
    }
    return state.deepCopy();
  }

  private String stage() {
    return state.path("stage").asText();
  }

  synchronized void waiting(Path dir) {
    handoff = dir.resolve(FILE);
    step("waiting");
  }

  void startValidation() {
    // Include the cost of starting the separate complete JVM in the local stage.
    step("validation", java.lang.management.ManagementFactory.getRuntimeMXBean().getStartTime());
  }

  void step(String next) {
    step(next, System.currentTimeMillis());
  }

  private synchronized void step(String next, long at) {
    String previous = stage();
    if (previous.equals(next) || previous.equals("done")) return;
    var d = (ObjectNode) state.get("durations");
    long since = state.get("since").asLong();
    long now = Math.max(since, at);
    d.put(previous, d.path(previous).asLong() + now - since);
    state.put("stage", next).put("since", now);
    if (handoff != null) persist(handoff);
  }

  private void persist(Path file) {
    try {
      replace(file, tmp -> JSON.writeValue(tmp.toFile(), state));
    } catch (IOException e) {
      System.err.println("처리 시간 기록을 저장하지 못했습니다.");
    }
  }

  private interface Writer {
    void write(Path tmp) throws IOException;
  }

  private static void replace(Path file, Writer write) throws IOException {
    Path tmp = Files.createTempFile(file.toAbsolutePath().getParent(), ".studio-", ".tmp");
    try {
      write.write(tmp);
      try {
        Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
      } catch (AtomicMoveNotSupportedException e) {
        Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
      }
    } finally {
      Files.deleteIfExists(tmp);
    }
  }

  private Path cache(Path review, List<Row> rows, String namespace) throws Exception {
    var digest = MessageDigest.getInstance("SHA-256");
    try (var out = new DigestOutputStream(OutputStream.nullOutputStream(), digest)) {
      JSON.writeValue(
          out, List.of(Main.VERSION, state.path("provider").asText(), base(namespace), rows));
    }
    Path root = review.toAbsolutePath().getParent().resolve(".ontology-studio");
    Path dir = root.resolve("cache");
    if (Files.isSymbolicLink(root) || Files.isSymbolicLink(dir)) throw new IOException();
    return dir.resolve(HexFormat.of().formatHex(digest.digest()) + ".json");
  }

  // Reuse the original proposal only. The same evidence checks and reasoner run again.
  boolean reuse(Path dir, Intake intake, String namespace, boolean fresh) throws Exception {
    if (fresh || !state.path("mode").asText().equals("ai")) return false;
    Proposals proposals;
    String source = "conversation";
    try {
      var file = cache(dir, intake.rows(), namespace);
      if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) return false;
      // Inline CLI graphs can exceed the indexing threshold of external JSON.
      // Keep their source and storage type intact when replaying the proposal.
      try (var parser = KgIndex.STREAM.createParser(file.toFile())) {
        if (parser.nextToken() == com.fasterxml.jackson.core.JsonToken.START_ARRAY) {
          JsonNode entry = JSON.readTree(parser);
          source = entry.required(0).asText();
          if (!Set.of("conversation", "codex").contains(source)) return false;
          proposals =
              new Proposals(
                  List.of(
                      JSON.treeToValue(
                          entry.required(1), studio.onto.OntologyEngine.Suggestion[].class)),
                  KnowledgeGraph.read(entry.get(2)));
        } else proposals = readSuggestions(file);
      }
    } catch (Exception ignored) {
      return false;
    }
    synchronized (this) {
      state.put("mode", "reuse");
    }
    prepareReview(dir, intake.rows(), proposals, namespace, source, this);
    return true;
  }

  void finish(Path dir, List<Row> rows, String namespace, Proposals proposals, String source) {
    synchronized (this) {
      step("done");
      persist(dir.resolve(FILE));
    }
    if (state.path("mode").asText().equals("ai")) {
      try {
        var file = cache(dir, rows, namespace);
        Files.createDirectories(file.getParent());
        Path ignore = file.getParent().resolve(".gitignore");
        if (!Files.exists(ignore, LinkOption.NOFOLLOW_LINKS))
          Files.writeString(ignore, "*\n", StandardOpenOption.CREATE_NEW);
        replace(
            file,
            tmp -> {
              if (proposals.indexed() != null)
                Files.copy(proposals.indexed(), tmp, StandardCopyOption.REPLACE_EXISTING);
              else
                JSON.writeValue(
                    tmp.toFile(), Arrays.asList(source, proposals.facts(), proposals.kg()));
            });
      } catch (Exception ignored) {
        System.err.println("AI 초안 재사용 파일을 저장하지 못했습니다.");
      }
    }
  }
}
