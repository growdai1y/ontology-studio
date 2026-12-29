package studio.onto.cli;

import static studio.onto.OntologyEngine.DEFAULT_BASE;
import static studio.onto.cli.Main.*;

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

  void start(int port, Path review, Path model, String base) throws Exception {
    try (var stream =
        new GZIPInputStream(
            Objects.requireNonNull(
                getClass().getResourceAsStream("/editor.html.gz"), "편집 UI 번들이 없습니다."))) {
      html = stream.readAllBytes();
    }
    if (review != null || model != null) {
      session.put("id", UUID.randomUUID().toString());
      session.put("base", base);
      session.put("ttl", model == null ? "" : Files.readString(model));
      session.put(
          "title",
          model == null
              ? review.toAbsolutePath().getFileName().toString()
              : model.getFileName().toString());
    }
    if (review != null) {
      folder = review;
      session.put("facts", candidates(folder.resolve("candidates.json")));
    }
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 16);
    server.createContext("/", this::handle);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.start();
    System.out.println("http://127.0.0.1:" + server.getAddress().getPort() + "/");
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
      if (!Set.of("127.0.0.1:" + port, "localhost:" + port).contains(host)) {
        send(x, 403, Map.of("error", "로컬 전용"));
        return;
      }
      if (x.getRequestMethod().equals("GET")) {
        if (route.equals("/")) send(x, 200, html);
        else if (route.equals("/api/session")) send(x, 200, session);
        else send(x, 404, Map.of());
        return;
      }
      if (!"POST".equals(x.getRequestMethod())
          || !("http://" + host).equals(x.getRequestHeaders().getFirst("Origin"))) {
        send(x, 403, Map.of("error", "로컬 편집기에서 실행하세요."));
        return;
      }
      if (!acquire()) {
        send(x, 409, Map.of("error", "이전 요청이 처리 중입니다."));
        return;
      }
      try {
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
    return switch (route) {
      case "/api/validate" ->
          ENGINE.validate(data.required("text").asText(), data.required("shapes").asText());
      case "/api/explain" ->
          Map.of(
              "axioms",
              ENGINE.explain(data.required("text").asText(), data.path("target").asText("")));
      case "/api/extract" -> {
        var rows = List.of(JSON.treeToValue(data.required("records"), Row[].class));
        var review = ENGINE.extract(rows);
        yield Map.of(
            "facts",
            review.facts(),
            "missed",
            review.missed().stream().map(rows::get).toList(),
            "snippets",
            review.snippets());
      }
      case "/api/merge" -> {
        var facts = List.of(JSON.treeToValue(data.required("facts"), Candidate[].class));
        var m =
            ENGINE.merge(
                data.required("ttl").asText(),
                data.required("base").asText(),
                facts,
                data.path("trace").asBoolean(false));
        yield m;
      }
      case "/api/save" -> {
        if (folder == null) throw new IllegalArgumentException("검토 폴더를 지정하세요.");
        String ttl = data.required("text").asText();
        ENGINE.merge(ttl, DEFAULT_BASE, List.of(), false);
        String file = "edited-" + UUID.randomUUID().toString().substring(0, 8) + ".ttl";
        write(folder.resolve(file), ttl);
        yield Map.of("file", file);
      }
      default -> throw new IllegalArgumentException("지원하지 않는 요청입니다.");
    };
  }
}
