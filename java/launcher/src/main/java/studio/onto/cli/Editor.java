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

  private record Upload(String token, List<Candidate> facts, String revision) {}

  private Upload upload;

  private void refreshTerms() throws Exception {
    indexTerms =
        index.stats.has("facts")
            ? List.of(JSON.treeToValue(index.stats.get("facts"), Candidate[].class))
            : draft.original().stream().map(c -> c.select(true)).toList();
    session.put("projectFacts", indexTerms);
  }

  private final boolean conversation;
  private final boolean claude;
  private final String previewHost;
  private Map<String, String> pending;

  private volatile StudioRun run;

  private void begin(boolean reference, boolean assistant) {
    run = new StudioRun(claude ? "claude" : assistant ? "conversation" : "codex", reference);
  }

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
      if (!run.snapshot().path("stage").asText().equals("waiting")) return Map.of("waiting", false);
      run.step("analysis");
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
    boolean reference = data.path("reference").asBoolean(false);
    begin(reference, conversation);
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
    session.put("practiceSession", true);
    if (reference) {
      prepareReview(folder, intake.rows(), intake.proposals(true), namespace, "reference", run);
      return currentSession();
    }
    if (run.reuse(folder, intake, namespace, data.path("fresh").asBoolean(false)))
      return currentSession();
    started = System.currentTimeMillis();
    if (conversation) {
      var dir =
          folder.resolveSibling(
              folder.getFileName() + "-input-" + UUID.randomUUID().toString().substring(0, 8));
      intake.handoff(dir);
      run.waiting(dir);
      pending = Map.of("input", dir.toString(), "review", folder.toString());
    }
    phase(conversation ? "connecting" : "cli");
    // The Claude Code skill consumes the same handoff. Never start a Codex worker in that mode.
    if (!claude) practiceWorker = Thread.startVirtualThread(() -> generatePractice(intake));
    return session.get("practiceJob");
  }

  private void generatePractice(Intake intake) {
    try {
      if (conversation) Thread.sleep(6500);
      synchronized (this) {
        if (practiceWorker != Thread.currentThread() || "conversation".equals(phase)) return;
        pending = null;
        session.remove("pending");
        run.step("analysis");
        phase("cli");
      }
      var proposals = intake.proposals(false);
      synchronized (this) {
        if (practiceWorker != Thread.currentThread()) return;
        prepareReview(folder, intake.rows(), proposals, namespace, "codex", run);
        currentSession();
      }
    } catch (Exception ex) {
      synchronized (this) {
        if (practiceWorker != Thread.currentThread()) return;
        run.step("failed");
        phase("failed");
        session.put(
            "practiceError",
            Objects.toString(ex.getMessage(), "Codex 연결 실패")
                .replace("현재 대화에서 이어가거나 ", "")
                .replace("현재 Codex 대화에서 이어가세요.", "예시 답안으로 연습할 수 있습니다."));
      }
    }
  }

  Editor(boolean conversation, boolean claude, String previewHost) {
    if (claude && previewHost != null)
      throw new IllegalArgumentException("Claude Code는 로컬 Preview를 사용하세요.");
    this.claude = claude;
    if (previewHost != null && !previewHost.matches("[a-z0-9][a-z0-9-]+--preview[.]chatgpt[.]site"))
      throw new IllegalArgumentException("Codex 비공개 미리보기 호스트를 확인하세요.");
    this.previewHost = previewHost;
    this.conversation = claude || conversation || previewHost != null;
  }

  void start(int port, Path review, Path model, String base, boolean selfTest) throws Exception {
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
    else {
      open(model);
      run = StudioRun.load(folder);
    }
    if (selfTest) startPractice(JSON.createObjectNode().put("reference", true));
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
    if (ProjectStore.exists(folder)) {
      index = new KgIndex(folder);
      refreshTerms();
    }
    if (model != null) {
      var saved = candidates(Path.of(model + ".json"));
      var sidecar = Path.of(model + ".kg.json");
      var kg = Files.exists(sidecar) ? KnowledgeGraph.read(JSON.readTree(sidecar.toFile())) : null;
      draft.verify(model, saved, kg);
      if (index == null || !index.stats.has("facts")) indexTerms = saved;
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
    if (run != null) session.put("timing", run.snapshot());
    session.put("indexed", draft != null && ProjectStore.exists(folder));
    session.put("conversation", conversation);
    session.put("hosted", previewHost != null);
    if (pending != null && phase == null) session.put("pending", pending);
    session.put("folder", folder.getFileName().toString());
    return Map.copyOf(session);
  }

  private void send(HttpExchange x, int status, Object result) throws IOException {
    var headers = x.getResponseHeaders();
    headers.set(
        "Content-Type",
        (result instanceof byte[] ? "text/html" : "application/json") + "; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    headers.set("X-Frame-Options", "DENY");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    if (result instanceof byte[] body) {
      x.sendResponseHeaders(status, body.length);
      x.getResponseBody().write(body);
    } else {
      x.sendResponseHeaders(status, 0);
      JSON.writeValue(x.getResponseBody(), result);
    }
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
        else if (route.equals("/api/timing")) {
          var active = run;
          send(x, 200, active == null ? Map.of() : active.snapshot());
        } else if (route.equals("/api/session")) send(x, 200, currentSession());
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
      var previousRun = run;
      try {
        if (route.equals("/api/index/import")) {
          if (draft == null) throw new IllegalArgumentException("먼저 AI 모델을 여세요.");
          String filename =
              URLDecoder.decode(
                  Objects.toString(x.getRequestHeaders().getFirst("X-KG-Name"), "kg.json"),
                  StandardCharsets.UTF_8);
          if (filename.length() > 240 || filename.chars().anyMatch(Character::isISOControl))
            throw new IllegalArgumentException("파일 이름을 확인하세요.");
          String token = x.getRequestHeaders().getFirst("X-Studio-Import");
          var plan = upload;
          if (token != null && (plan == null || !token.equals(plan.token())))
            throw new IOException("가져오기를 다시 시작하세요.");
          if (index != null) index.guard(token == null ? "" : plan.revision());
          var terms = token != null ? plan.facts() : indexTerms;
          upload = null;
          var result =
              KgIndex.load(
                  folder,
                  x.getRequestBody(),
                  draft.base(),
                  draft.build(terms).ttl(),
                  filename,
                  null,
                  terms,
                  index);
          if (index == null) index = new KgIndex(folder);
          refreshTerms();
          send(x, 200, result);
          return;
        }
        Object value;
        var stream = x.getRequestBody();
        if (route.startsWith("/api/files/")) {
          var rows = ENGINE.readStream("upload." + route.substring(11), stream);
          value =
              Map.of(
                  "records",
                  rows.stream().map(row -> List.of(row.location(), row.cells())).toList());
        } else if (Set.of(
                "/api/preview",
                "/api/assistant",
                "/api/generate",
                "/api/index/prepare",
                "/api/index/sync",
                "/api/merge",
                "/api/save",
                "/api/cafe")
            .contains(route)) {
          value = dispatchJson(route, JSON.readTree(stream));
        } else {
          byte[] input = stream.readNBytes(10485761);
          if (input.length > 10485760) throw new IOException("요청은 10 MiB 이하만 지원합니다.");
          value = dispatch(route, input);
        }
        send(x, 200, value);
      } catch (Exception ex) {
        if (run != null && previousRun != run) run.step("failed");
        String message = Objects.toString(ex.getMessage(), ex.getClass().getSimpleName());
        send(x, 422, Map.of("error", message.substring(0, Math.min(1500, message.length()))));
      } finally {
        work.release();
      }
    }
  }

  private Object dispatch(String route, byte[] input) throws Exception {
    if (route.equals("/api/local-validation"))
      return LocalValidation.check(folder, input, previewHost);
    if (route.equals("/api/reason"))
      return ENGINE.reason(new String(input, StandardCharsets.UTF_8));
    return dispatchJson(route, JSON.readTree(input));
  }

  private Object dispatchJson(String route, JsonNode data) throws Exception {
    if (route.startsWith("/api/index/")) {
      if (draft == null) throw new IllegalArgumentException("AI 검토 폴더가 필요합니다.");
      if (route.equals("/api/index/prepare") || route.equals("/api/index/sync")) {
        var facts = List.of(JSON.treeToValue(data.required("facts"), Candidate[].class));
        String ttl = draft.build(facts).ttl();
        String revision = data.path("revision").asText("");
        if (index == null && ProjectStore.exists(folder)) index = new KgIndex(folder);
        if (index != null) index.guard(revision);
        if (route.endsWith("/prepare")) {
          upload = new Upload(UUID.randomUUID().toString(), facts, revision);
          return Map.of("token", upload.token(), "ttl", ttl);
        }
        if (index == null) return Map.of("indexed", false);
        var result =
            index.sync(
                ttl,
                JSON.valueToTree(indexTerms),
                data.get("facts"),
                data.path("confirm").asBoolean());
        refreshTerms();
        return result;
      }
      if (index == null) index = new KgIndex(folder);
      return switch (route) {
        case "/api/index/stats" -> index.stats();
        case "/api/index/search" -> index.search(data);
        case "/api/index/page" -> index.page(data);
        case "/api/index/edit" -> {
          index.guard(data.path("revision").asText());
          yield index.change(data);
        }
        case "/api/index/restore" -> {
          index.guard(data.path("revision").asText());
          index.restore();
          refreshTerms();
          session.remove("saved");
          session.remove("savedKg");
          session.remove("ttl");
          yield index.stats();
        }
        case "/api/index/check", "/api/index/view" -> {
          if (previewHost != null) throw new IOException("로컬에서만 실행할 수 있습니다.");
          index.guard(data.path("revision").asText());
          yield ProjectValidation.run(index, data, route.endsWith("/view"));
        }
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
            upload = null;
          }
          folder = folder.resolveSibling(freshFolder());
          run = null;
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
        boolean assistant = route.equals("/api/assistant");
        boolean reference = !assistant && data.path("reference").asBoolean(false);
        if (!assistant && conversation && !reference)
          throw new IllegalArgumentException("현재 대화에서 생성해 주세요.");
        begin(reference, assistant);
        var intake = Intake.select(data);
        session.put("practiceSession", data.path("practice").asBoolean(false));
        if (run.reuse(folder, intake, namespace, data.path("fresh").asBoolean(false)))
          yield currentSession();
        if (assistant) {
          var requestDir =
              folder.resolveSibling(
                  folder.getFileName() + "-input-" + UUID.randomUUID().toString().substring(0, 8));
          intake.handoff(requestDir);
          run.waiting(requestDir);
          synchronized (this) {
            pending = Map.of("input", requestDir.toString(), "review", folder.toString());
            // The skill reads this line from its own server process. No document text in stdout.
            json(Map.of("ontology_request", pending));
            yield pending;
          }
        }
        if (!reference) run.step("analysis");
        var suggestions = intake.proposals(reference);
        String source = reference ? "reference" : "codex";
        synchronized (this) {
          prepareReview(folder, intake.rows(), suggestions, namespace, source, run);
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
