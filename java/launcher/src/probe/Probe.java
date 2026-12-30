import jakarta.servlet.http.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.UUID;
import org.apache.jena.fuseki.main.FusekiServer;
import org.apache.jena.query.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.sparql.core.TriplePath;
import org.apache.jena.sparql.syntax.*;
import org.apache.jena.system.Txn;
import org.apache.jena.tdb2.TDB2Factory;

public class Probe {
  // Only basic triple patterns. Never forward SERVICE, FROM, extensions or updates.
  static Query parse(String text) {
    Query q = QueryFactory.create(text, Syntax.syntaxSPARQL_11);
    if (!q.isAskType()
        || q.hasDatasetDescription()
        || q.hasValues()
        || q.hasLimit()
        || q.hasOffset()
        || q.hasGroupBy()
        || q.hasHaving()
        || q.hasOrderBy()
        || !(q.getQueryPattern() instanceof ElementGroup group)
        || group.size() != 1
        || !(group.get(0) instanceof ElementPathBlock block)
        || block.isEmpty()
        || block.getPattern().size() > 32)
      throw new IllegalArgumentException("ASK { ... } 안에 기본 트리플 패턴을 입력하세요.");
    for (TriplePath triple : block.getPattern()) {
      if (!triple.isTriple()
          || triple.getPredicate().isURI()
              && org.apache.jena.sparql.pfunction.PropertyFunctionRegistry.get()
                  .isRegistered(triple.getPredicate().getURI()))
        throw new IllegalArgumentException("경로와 속성 함수는 지원하지 않습니다.");
    }
    return q;
  }

  public static void main(String[] args) throws Exception {
    try {
      boolean view = args[0].equals("view");
      boolean project = args.length > 1;
      String graph = Files.readString(Path.of("graph"));
      Query query;
      if (view) {
        // TDB2 scans the same graph index on each page. Don't sort the entire project
        // to return 100 triples. The Studio process exclusively owns this project.
        query =
            QueryFactory.create(
                "SELECT ?s ?p ?o WHERE { ?s ?p ?o }" + (project ? "" : " ORDER BY ?s ?p ?o"));
        if (project) {
          query.setLimit(100);
          query.setOffset(Long.parseLong(args[2]));
        }
      } else {
        query = parse(Files.readString(Path.of("test.rq")));
      }
      if (project && !view) {
        // These are internal graph names, never user-supplied dataset clauses.
        query.addGraphURI("urn:studio:ontology");
        query.addGraphURI("urn:studio:data");
      } else {
        query.setQueryPattern(
            new ElementNamedGraph(
                ResourceFactory.createResource(graph).asNode(), query.getQueryPattern()));
      }
      Dataset db = TDB2Factory.connectDataset(project ? args[1] : "tdb2");
      try {
        if (!project) {
          Model model = ModelFactory.createDefaultModel();
          RDFParser.source(Path.of("model.ttl")).lang(Lang.TURTLE).parse(model);
          if (model.isEmpty()) throw new IllegalArgumentException("빈 모델입니다.");
          if (view && model.size() > 50000)
            throw new IllegalArgumentException("조회 한도는 50,000개입니다. 모델 범위를 줄이세요.");
          Txn.executeWrite(db, () -> db.addNamedModel(graph, model));
          Txn.executeRead(
              db,
              () -> {
                var stored = db.getNamedModel(graph);
                if (stored.size() != model.size() || !stored.isIsomorphicWith(model))
                  throw new IllegalArgumentException("TDB2 적재 후 모델이 다릅니다. 리터럴 표기를 확인하세요.");
              });
          Files.writeString(Path.of("count"), Long.toString(model.size()));
        } else if (view) {
          long count = Txn.calculateRead(db, () -> db.getNamedModel(graph).size());
          Files.writeString(Path.of("count"), Long.toString(count));
        }
        String secret = UUID.randomUUID().toString();
        var server =
            FusekiServer.create()
                .port(0)
                .loopback(true)
                .enableCors(false)
                .add("/check", db, false)
                .addFilter(
                    "/*",
                    (req, res, chain) -> {
                      if (secret.equals(((HttpServletRequest) req).getHeader("X-Check")))
                        chain.doFilter(req, res);
                      else ((HttpServletResponse) res).sendError(403);
                    })
                .build();
        server.start();
        try {
          var url = URI.create("http://127.0.0.1:" + server.getPort() + "/check/query");
          var client = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build();
          var request =
              HttpRequest.newBuilder(url)
                  .timeout(Duration.ofSeconds(project ? 240 : 20))
                  .header("X-Check", secret)
                  .header("Content-Type", "application/sparql-query")
                  .header("Accept", "application/sparql-results+json")
                  .POST(HttpRequest.BodyPublishers.ofString(query.toString()))
                  .build();
          var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
          try (var in = response.body();
              var out = Files.newOutputStream(Path.of("answer.json"))) {
            if (response.statusCode() != 200)
              throw new IllegalStateException("Fuseki HTTP " + response.statusCode());
            byte[] part = new byte[16384];
            int total = 0;
            for (int len; (len = in.read(part)) != -1; ) {
              total += len;
              if (total > 32 * 1024 * 1024)
                throw new IllegalArgumentException("조회 결과가 32 MiB를 초과합니다.");
              out.write(part, 0, len);
            }
          }
        } finally {
          server.stop();
        }
      } finally {
        db.close();
      }
    } catch (Exception e) {
      Files.writeString(Path.of("failure"), e.toString());
      throw e;
    }
  }
}
