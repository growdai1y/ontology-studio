package studio.onto.cli;

import static studio.onto.cli.Main.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.zip.GZIPInputStream;
import studio.onto.OntologyEngine.*;

final class Editor {
  private final Map<String, Object> session = new HashMap<>();
  private final Semaphore work = new Semaphore(1);
  private byte[] html;
  private Path folder;
  private String namespace;
  private volatile Draft draft;
  private KgIndex index;
  private List<Candidate> indexTerms;
  private final boolean conversation;
  private final String previewHost;
  private Map<String, String> pending;

  private Thread practiceWorker;
  private String phase;
  private List<Integer> selection;
  private long started;

  private void phase(String next) {
    phase = next;
    session.put("practiceJob", Map.of("phase", next, "selected", selection, "started", started));
  }

  // The foreground skill consumes a request once. Browser polls never count as acceptance.
  private synchronized Object listen() {
    if (pending != null && (phase == null || "connecting".equals(phase))) {
      if (phase != null) phase("conversation");
      return Map.of("ontology_request", pending);
    }
    return Map.of("waiting", phase == null && draft == null);
  }

  private synchronized Object startPractice(JsonNode data) throws Exception {
    if (phase != null || pending != null || draft != null || Files.exists(folder))
      throw new IllegalArgumentException("이미 진행 중인 연습입니다.");
    // Only the bundled example may switch providers automatically. Rebuild the
    // input on the server so uploaded text can never enter this request.
    var records = new ArrayList<Row>();
    for (var file : List.of("요구사항정의서.txt", "용어사전.csv", "속성정의서.csv"))
      records.addAll(ENGINE.read(file, Codex.resource("practice/" + file)));
    var input = JSON.createObjectNode();
    input.set("records", JSON.valueToTree(records));
    var snippets = ENGINE.design(records, List.of()).snippets();
    var all =
        java.util.stream.IntStream.range(0, snippets.size())
            .filter(i -> !snippets.get(i).isBlank())
            .boxed()
            .toList();
    selection =
        data.has("selected")
            ? List.of(JSON.treeToValue(data.get("selected"), Integer[].class))
            : all;
    input.set("selected", JSON.valueToTree(selection));
    var intake = Intake.select(input);
    if (data.path("reference").asBoolean(false)) {
      prepareReview(folder, intake.rows(), intake.proposals(true), namespace, "reference");
      return currentSession();
    }
    started = System.currentTimeMillis();
    if (conversation) {
      var dir =
          folder.resolveSibling(
              folder.getFileName() + "-input-" + UUID.randomUUID().toString().substring(0, 8));
      intake.handoff(dir);
      pending = Map.of("input", dir.toString(), "review", folder.toString());
    }
    phase(conversation ? "connecting" : "cli");
    practiceWorker = Thread.startVirtualThread(() -> generatePractice(intake));
    return session.get("practiceJob");
  }

  private void generatePractice(Intake intake) {
    try {
      if (conversation) Thread.sleep(6500);
      synchronized (this) {
        if (practiceWorker != Thread.currentThread() || "conversation".equals(phase)) return;
        pending = null;
        session.remove("pending");
        phase("cli");
      }
      var proposals = intake.proposals(false);
      synchronized (this) {
        if (practiceWorker != Thread.currentThread()) return;
        prepareReview(folder, intake.rows(), proposals, namespace, "codex");
        currentSession();
      }
    } catch (Exception ex) {
      synchronized (this) {
        if (practiceWorker != Thread.currentThread()) return;
        phase("failed");
        session.put(
            "practiceError",
            Objects.toString(ex.getMessage(), "Codex 연결 실패")
                .replace("현재 대화에서 이어가거나 ", "")
                .replace("현재 Codex 대화에서 이어가세요.", "예시 답안으로 연습할 수 있습니다."));
      }
    }
  }

  Editor(boolean conversation, String previewHost) {
    if (previewHost != null && !previewHost.matches("[a-z0-9][a-z0-9-]+--preview[.]chatgpt[.]site"))
      throw new IllegalArgumentException("Codex 비공개 미리보기 호스트를 확인하세요.");
    this.previewHost = previewHost;
    this.conversation = conversation || previewHost != null;
  }

  void start(int port, Path review, Path model, String base) throws Exception {
    try (var stream =
        new GZIPInputStream(
            Objects.requireNonNull(
                getClass().getResourceAsStream("/editor.html.gz"), "편집 UI 번들이 없습니다."))) {
      html = stream.readAllBytes();
    }
    if (model != null && review == null) review = model.toAbsolutePath().getParent();
    if (review == null) review = freshFolder();
    folder = review;
    namespace = base;
    if (model == null && Files.notExists(folder)) session.put("waiting", true);
    else open(model);
    var server =
        HttpServer.create(
            new InetSocketAddress(previewHost == null ? "127.0.0.1" : "0.0.0.0", port), 16);
    server.createContext("/", this::handle);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.start();
    System.out.println(
        previewHost == null
            ? "http://127.0.0.1:" + server.getAddress().getPort() + "/"
            : "https://" + previewHost + "/");
  }

  private static Path freshFolder() {
    return Path.of("review-" + UUID.randomUUID().toString().substring(0, 8));
  }

  private void open(Path model) throws Exception {
    draft = Draft.load(folder, namespace);
    indexTerms = draft.original().stream().map(c -> c.select(true)).toList();
    // Show only cited rows in the local panel. Never persist quotes in the model.
    var snippets = new HashMap<List<String>, String>();
    if (Files.isRegularFile(folder.resolve("snippets.json")))
      for (var row : JSON.readTree(folder.resolve("snippets.json").toFile()))
        snippets.put(
            List.of(row.path("file").asText(), row.path("location").asText()),
            row.path("text").asText());
    session.put(
        "quotes",
        draft.original().stream()
            .map(
                c ->
                    c.evidence().stream()
                        .map(e -> snippets.getOrDefault(List.of(e.file(), e.location()), ""))
                        .toList())
            .toList());
    session.put(
        "source",
        JSON.readTree(folder.resolve("model.json").toFile()).path("source").asText("conversation"));
    session.put("base", draft.base());
    session.put("title", folder.toAbsolutePath().getFileName().toString());
    session.put("facts", draft.original());
    if (draft.kg() != null) {
      session.put("kg", draft.kg());
      if (!draft.kgSources().isEmpty()) session.put("kgSources", draft.kgSources());
    }
    if (model != null) {
      var saved = candidates(Path.of(model + ".json"));
      var sidecar = Path.of(model + ".kg.json");
      var kg = Files.exists(sidecar) ? KnowledgeGraph.read(JSON.readTree(sidecar.toFile())) : null;
      draft.verify(model, saved, kg);
      indexTerms = saved;
      if (kg != null) session.put("savedKg", kg);
      session.put("saved", saved);
      session.put("ttl", Files.readString(model));
    }
  }

  private synchronized Map<String, Object> currentSession() {
    if (session.containsKey("waiting") && Files.isRegularFile(folder.resolve("model.json"))) {
      try {
        open(null);
        session.remove("waiting");
        phase = null;
        practiceWorker = null;
        session.remove("practiceJob");
        session.remove("practiceError");
        pending = null;
        session.remove("pending");
      } catch (Exception e) {
        return Map.of("waiting", true, "error", Objects.toString(e.getMessage(), "AI 초안 확인 실패"));
      }
    }
    session.put(
        "indexed",
        draft != null
            && Files.isRegularFile(folder.resolve(KgIndex.FILE), LinkOption.NOFOLLOW_LINKS));
    session.put("conversation", conversation);
    session.put("hosted", previewHost != null);
    if (pending != null && phase == null) session.put("pending", pending);
    session.put("folder", folder.getFileName().toString());
    return Map.copyOf(session);
  }

  private void send(HttpExchange x, int status, Object result) throws IOException {
    byte[] body = result instanceof byte[] bytes ? bytes : JSON.writeValueAsBytes(result);
    var headers = x.getResponseHeaders();
    headers.set(
        "Content-Type",
        (result instanceof byte[] ? "text/html" : "application/json") + "; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    headers.set("X-Frame-Options", "DENY");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    x.sendResponseHeaders(status, body.length);
    x.getResponseBody().write(body);
  }

  private boolean acquire() {
    try {
      return work.tryAcquire(5, TimeUnit.SECONDS);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return false;
    }
  }

  private void handle(HttpExchange x) throws IOException {
    try (x) {
      String route = x.getRequestURI().getPath();
      String host = x.getRequestHeaders().getFirst("Host");
      int port = x.getLocalAddress().getPort();
      boolean local =
          x.getRemoteAddress().getAddress().isLoopbackAddress()
              && Set.of("127.0.0.1:" + port, "localhost:" + port).contains(host);
      boolean hosted = previewHost != null && previewHost.equals(host);
      if (!local && !hosted) {
        send(x, 403, Map.of("error", "로컬 전용"));
        return;
      }
      if (x.getRequestMethod().equals("GET")) {
        if (route.equals("/")) send(x, 200, html);
        else if (route.equals("/api/session")) send(x, 200, currentSession());
        else send(x, 404, Map.of());
        return;
      }
      if (local
          && conversation
          && route.equals("/api/listen")
          && "POST".equals(x.getRequestMethod())
          && "1".equals(x.getRequestHeaders().getFirst("X-Studio-Listener"))
          && x.getRequestHeaders().getFirst("Origin") == null) {
        send(x, 200, listen());
        return;
      }
      if (!"POST".equals(x.getRequestMethod())
          || !((hosted ? "https://" : "http://") + host)
              .equals(x.getRequestHeaders().getFirst("Origin"))) {
        send(x, 403, Map.of("error", "로컬 편집기에서 실행하세요."));
        return;
      }
      if (!acquire()) {
        send(x, 409, Map.of("error", "이전 요청이 처리 중입니다."));
        return;
      }
      try {
        if (route.equals("/api/index/import")) {
          if (draft == null) throw new IllegalArgumentException("먼저 AI 모델을 여세요.");
          String filename =
              URLDecoder.decode(
                  Objects.toString(x.getRequestHeaders().getFirst("X-KG-Name"), "kg.json"),
                  StandardCharsets.UTF_8);
          if (filename.length() > 240 || filename.chars().anyMatch(Character::isISOControl))
            throw new IllegalArgumentException("파일 이름을 확인하세요.");
          send(
              x,
              200,
              KgIndex.load(
                  folder,
                  x.getRequestBody(),
                  draft.base(),
                  draft.build(indexTerms).ttl(),
                  filename,
                  null));
          return;
        }
        byte[] input = x.getRequestBody().readNBytes(10485761);
        if (input.length > 10485760) throw new IOException("요청은 10 MiB 이하만 지원합니다.");
        Object value = dispatch(route, input);
        send(x, 200, value);
      } catch (Exception ex) {
        String message = Objects.toString(ex.getMessage(), ex.getClass().getSimpleName());
        send(x, 422, Map.of("error", message.substring(0, Math.min(1500, message.length()))));
      } finally {
        work.release();
      }
    }
  }

  private Object dispatch(String route, byte[] input) throws Exception {
    if (route.startsWith("/api/files/")) {
      var rows = ENGINE.read("upload." + route.substring(11), input);
      return Map.of(
          "records", rows.stream().map(row -> List.of(row.location(), row.cells())).toList());
    }
    if (route.equals("/api/reason"))
      return ENGINE.reason(new String(input, StandardCharsets.UTF_8));
    var data = JSON.readTree(input);
    if (route.startsWith("/api/index/")) {
      if (draft == null) throw new IllegalArgumentException("AI 검토 폴더가 필요합니다.");
      if (index == null) index = new KgIndex(folder);
      return switch (route) {
        case "/api/index/stats" -> index.stats();
        case "/api/index/search" -> index.search(data);
        case "/api/index/page" -> index.page(data);
        case "/api/index/edit" -> index.change(data);
        case "/api/index/export" ->
            index.export(
                folder.resolve("project-" + UUID.randomUUID().toString().substring(0, 8) + ".ttl"));
        default -> throw new IllegalArgumentException("지원하지 않는 작업입니다.");
      };
    }
    return switch (route) {
      case "/api/preview" ->
          Map.of("snippets", ENGINE.design(Intake.rows(data), List.of()).snippets());
      case "/api/practice" -> startPractice(data);
      case "/api/new" -> {
        synchronized (this) {
          if (practiceWorker != null) practiceWorker.interrupt();
          practiceWorker = null;
          phase = null;
          if (index != null) {
            index.close();
            index = null;
          }
          folder = freshFolder();
          draft = null;
          pending = null;
          session.clear();
          session.put("waiting", true);
        }
        yield Map.of("ok", true);
      }
      case "/api/generate", "/api/assistant" -> {
        if (phase != null || draft != null || Files.exists(folder))
          throw new IllegalArgumentException("이미 생성된 초안입니다. 패널을 다시 열어 주세요.");
        if (pending != null)
          throw new IllegalArgumentException("이 패널에서 이미 대화에 요청했습니다. 새로고침하여 확인하세요.");
        var intake = Intake.select(data);
        if (route.equals("/api/assistant")) {
          var requestDir =
              folder.resolveSibling(
                  folder.getFileName() + "-input-" + UUID.randomUUID().toString().substring(0, 8));
          intake.handoff(requestDir);
          synchronized (this) {
            pending = Map.of("input", requestDir.toString(), "review", folder.toString());
            // The skill reads this line from its own server process. No document text in stdout.
            json(Map.of("ontology_request", pending));
            yield pending;
          }
        }
        boolean reference = data.path("reference").asBoolean(false);
        if (conversation && !reference) throw new IllegalArgumentException("현재 대화에서 생성해 주세요.");
        var suggestions = intake.proposals(reference);
        String source = reference ? "reference" : "codex";
        synchronized (this) {
          prepareReview(folder, intake.rows(), suggestions, namespace, source);
          yield currentSession();
        }
      }
      case "/api/validate" ->
          ENGINE.validate(data.required("text").asText(), data.required("shapes").asText());
      case "/api/explain" ->
          Map.of(
              "axioms",
              ENGINE.explain(data.required("text").asText(), data.path("target").asText("")));
      case "/api/merge", "/api/save", "/api/cafe" -> {
        if (draft == null) throw new IllegalArgumentException("AI 초안이 있는 검토 폴더를 지정하세요.");
        var facts = List.of(JSON.treeToValue(data.required("facts"), Candidate[].class));
        var kg = KnowledgeGraph.read(data.get("kg"));
        var model = draft.build(facts, kg);
        if (route.equals("/api/cafe")) {
          if (kg == null || !Set.of("practice", "reference").contains(session.get("source")))
            throw new IllegalArgumentException("카페 연습 KG가 필요합니다.");
          yield CafeRules.run(model.ttl());
        }
        if (route.equals("/api/merge")) yield model;
        String file = "edited-" + UUID.randomUUID().toString().substring(0, 8) + ".ttl";
        write(folder.resolve(file + ".json"), JSON.writeValueAsString(facts));
        if (kg != null) write(folder.resolve(file + ".kg.json"), JSON.writeValueAsString(kg));
        write(folder.resolve(file), model.ttl());
        yield Map.of("file", file);
      }
      default -> throw new IllegalArgumentException("지원하지 않는 요청입니다.");
    };
  }
}
