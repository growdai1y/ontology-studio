package studio.onto.cli;

import static studio.onto.cli.Main.JSON;

import com.fasterxml.jackson.core.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.zip.GZIPInputStream;
import org.apache.jena.datatypes.TypeMapper;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.vocabulary.*;

/** Rebuildable search and editing index for a project dataset. */
final class KgIndex implements AutoCloseable {
  static final String FILE = "project-kg.sqlite";
  static final JsonFactory STREAM =
      JsonFactory.builder()
          .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
          .streamReadConstraints(
              StreamReadConstraints.builder()
                  .maxStringLength(16384)
                  .maxNestingDepth(24)
                  .maxNameLength(256)
                  .build())
          .build();
  Connection db;
  JsonNode stats;
  Schema schema;
  String base;
  String ttl;

  record Prop(String iri, String domain, String range) {}

  static final class Schema {
    final Map<String, String> classes = new HashMap<>();
    final Map<String, Prop> edges = new HashMap<>(), attrs = new HashMap<>();
    final Map<String, Set<String>> parents = new HashMap<>();

    Schema(String ttl) {
      var model = RDFParser.fromString(ttl).lang(Lang.TURTLE).toModel();
      for (var st : model.listStatements(null, RDFS.label, (RDFNode) null).toList()) {
        var r = st.getSubject();
        String name = st.getString(), uri = r.getURI();
        if (r.hasProperty(RDF.type, OWL.Class)) classes.put(name, uri);
        if (r.hasProperty(RDF.type, OWL.ObjectProperty)
            || r.hasProperty(RDF.type, OWL.DatatypeProperty)) {
          var map = r.hasProperty(RDF.type, OWL.ObjectProperty) ? edges : attrs;
          map.put(
              name,
              new Prop(
                  uri,
                  r.getPropertyResourceValue(RDFS.domain).getURI(),
                  r.getPropertyResourceValue(RDFS.range).getURI()));
        }
      }
      for (var entry : classes.entrySet()) {
        var seen = new HashSet<String>();
        var q = new ArrayDeque<String>();
        q.add(entry.getValue());
        while (!q.isEmpty()) {
          var u = q.remove();
          if (!seen.add(u)) continue;
          for (var p : model.getResource(u).listProperties(RDFS.subClassOf).toList())
            q.add(p.getResource().getURI());
        }
        parents.put(entry.getKey(), seen);
      }
      model.close();
    }

    void check(String kind, String type, String name, String target, long row) {
      Prop p = (kind.equals("edges") ? edges : attrs).get(name);
      if (p == null
          || type == null
          || target == null
          || !parents.getOrDefault(type, Set.of()).contains(p.domain)
          || (kind.equals("edges") && !parents.getOrDefault(target, Set.of()).contains(p.range)))
        throw new IllegalArgumentException(
            kind + " " + row + "행 · 연결 대상이나 속성 유형이 맞지 않습니다. " + name);
      if (kind.equals("values") && !TypeMapper.getInstance().getTypeByName(p.range).isValid(target))
        throw new IllegalArgumentException("속성값 자료형 오류 · " + name + " " + row + "행");
    }
  }

  static Connection connect(Path file) throws Exception {
    Class.forName("org.sqlite.JDBC");
    Connection c = DriverManager.getConnection("jdbc:sqlite:" + file.toAbsolutePath());
    try (var s = c.createStatement()) {
      s.execute("PRAGMA trusted_schema=OFF");
      s.execute("PRAGMA temp_store=FILE");
      s.execute("PRAGMA cache_size=-32768");
      s.execute("PRAGMA busy_timeout=5000");
    } catch (Exception e) {
      c.close();
      throw e;
    }
    return c;
  }

  static void tables(java.sql.Statement s) throws SQLException {
    s.execute("create table meta(stats text,base text,ttl text)");
    s.execute(
        "create table nodes(id text primary key,type text,label text,ref integer,rev integer"
            + " default 0)");
    s.execute("create table edges(src text,prop text,dst text,ref integer,rev integer default 0)");
    s.execute("create table attrs(src text,prop text,val text,ref integer,rev integer default 0)");
    s.execute(
        "create table history(kind text,seq integer,previous text,updated text,stamp text"
            + " default current_timestamp)");
  }

  static void indexes(java.sql.Statement s) throws SQLException {
    s.execute("create unique index unique_edges on edges(src,prop,dst)");
    s.execute("create unique index unique_attrs on attrs(src,prop,val)");
    s.execute("create index edge_out on edges(src)");
    s.execute("create index edge_in on edges(dst)");
    s.execute("create index attr_node on attrs(src)");
    s.execute("create index node_label on nodes(label,id)");
    s.execute("create index node_type on nodes(type,label,id)");
  }

  final ProjectStore store;

  KgIndex(Path dir) throws Exception {
    store = new ProjectStore(dir);
    try {
      boolean legacy = !store.recover();
      if (legacy) store.snapshot();
      reopen();
      if (legacy) {
        verifyData(schema);
        store.persist(this, null, 0, null);
      }
    } catch (Exception ex) {
      close();
      throw ex;
    }
  }

  void reopen() throws Exception {
    db = connect(store.cache);
    readMeta();
  }

  void readMeta() throws Exception {
    try (var st = db.createStatement();
        var r = st.executeQuery("select stats,base,ttl from meta")) {
      if (!r.next()) throw new IOException("KG 메타데이터가 없습니다.");
      stats = JSON.readTree(r.getString(1));
      base = r.getString(2);
      ttl = r.getString(3);
      schema = new Schema(ttl);
    }
  }

  public void close() throws Exception {
    try {
      if (db != null) db.close();
    } finally {
      store.close();
    }
  }

  JsonNode stats() {
    return ((ObjectNode) stats)
        .deepCopy()
        .put("revision", store.version)
        .put("backup", store.hasBackup());
  }

  static InputStream decode(InputStream raw) throws Exception {
    var b = new BufferedInputStream(raw, 65536);
    b.mark(2);
    boolean gz = b.read() == 31 && b.read() == 139;
    b.reset();
    return gz ? new GZIPInputStream(b, 65536) : b;
  }

  static Object load(
      Path folder,
      InputStream raw,
      String base,
      String ttl,
      String origin,
      Map<Integer, JsonNode> citations)
      throws Exception {
    return load(folder, raw, base, ttl, origin, citations, null, null);
  }

  private KgIndex(ProjectStore target, Path tmp) throws Exception {
    store = target;
    publish(tmp);
  }

  // Do not publish a staged index until the complete RDF transaction succeeds.
  void publish(Path tmp) throws Exception {
    var original = db;
    try (var staged = connect(tmp)) {
      db = staged;
      readMeta();
      if (original != null) {
        verifyData(schema);
        store.snapshot();
      }
      store.persist(this, null, 0, null);
    } finally {
      db = original;
      if (db != null) readMeta();
    }
    if (original != null) original.close();
    try {
      Files.move(tmp, store.cache, StandardCopyOption.REPLACE_EXISTING);
    } catch (IOException error) {
      // The dataset is already committed. Recover the cache from that revision.
      store.recover();
    }
    if (original != null) reopen();
  }

  static Object load(
      Path folder,
      InputStream raw,
      String base,
      String ttl,
      String origin,
      Map<Integer, JsonNode> citations,
      Object facts,
      KgIndex replace)
      throws Exception {
    if (replace == null && ProjectStore.exists(folder))
      throw new IllegalArgumentException("이미 연결된 KG가 있습니다. 다른 검토 폴더를 사용하세요.");
    var temp = Files.createTempFile(folder, "kg-build-", ".tmp");
    try {
      var schema = new Schema(ttl);
      var stats = new LinkedHashMap<String, Object>();
      stats.put("origin", origin);
      if (facts != null) stats.put("facts", facts);
      try (var db = connect(temp);
          var s = db.createStatement();
          var parser = STREAM.createParser(decode(raw))) {
        // This database is private until fully verified and closed. Never disable journaling on a
        // live graph.
        s.execute("pragma journal_mode=OFF");
        s.execute("pragma synchronous=OFF");
        db.setAutoCommit(false);
        tables(s);
        if (parser.nextToken() != JsonToken.START_OBJECT)
          throw new IOException("KG JSON 객체가 필요합니다.");
        if (citations != null) {
          while (parser.nextToken() == JsonToken.FIELD_NAME) {
            String key = parser.currentName();
            parser.nextToken();
            if (key.equals("kg")) break;
            parser.skipChildren();
          }
          if (parser.currentToken() != JsonToken.START_OBJECT)
            throw new IOException("kg 객체가 필요합니다.");
        }
        var counts = new LinkedHashMap<String, Long>();
        while (parser.nextToken() == JsonToken.FIELD_NAME) {
          String part = parser.currentName();
          if (parser.nextToken() != JsonToken.START_ARRAY) throw new IOException("KG 배열이 필요합니다.");
          long size = ingest(db, parser, part, schema, citations);
          counts.put(part, size);
        }
        if (citations != null)
          while (parser.nextToken() == JsonToken.FIELD_NAME) {
            parser.nextToken();
            parser.skipChildren();
          }
        if (parser.nextToken() != null
            || !counts.keySet().equals(Set.of("nodes", "edges", "values"))
            || counts.get("nodes") == 0)
          throw new IOException("nodes, edges, values 배열과 하나 이상의 개체가 필요합니다.");
        stats.putAll(counts);
        stats.put("first", scalar(db, "select id from nodes order by rowid limit 1"));
        indexes(s);
        var types = new TreeMap<String, Long>();
        try (var r = s.executeQuery("select type,count(*) from nodes group by type")) {
          while (r.next()) types.put(r.getString(1), r.getLong(2));
        }
        stats.put("types", types);
        var totals = new HashMap<List<String>, Long>();
        try (var r =
            s.executeQuery(
                "select a.type,e.prop,b.type,e.ref,a.label,b.label from edges e left join nodes a"
                    + " on a.id=e.src left join nodes b on b.id=e.dst")) {
          while (r.next()) {
            String type = r.getString(1), prop = r.getString(2), dest = r.getString(3);
            schema.check("edges", type, prop, dest, r.getLong(4));
            if (citations != null)
              KnowledgeGraph.cite(citations, r.getInt(4), r.getString(5), prop, r.getString(6));
            totals.merge(List.of(type, prop, dest), 1L, Long::sum);
          }
        }
        stats.put(
            "links",
            totals.entrySet().stream()
                .map(
                    e ->
                        Map.of(
                            "source",
                            e.getKey().get(0),
                            "property",
                            e.getKey().get(1),
                            "target",
                            e.getKey().get(2),
                            "count",
                            e.getValue()))
                .toList());
        try (var r =
            s.executeQuery(
                "select n.type,a.prop,a.val,a.ref,n.label from attrs a left join nodes n on"
                    + " n.id=a.src")) {
          while (r.next()) {
            schema.check("values", r.getString(1), r.getString(2), r.getString(3), r.getLong(4));
            if (citations != null)
              KnowledgeGraph.cite(citations, r.getInt(4), r.getString(5), r.getString(3));
          }
        }
        try (var m = db.prepareStatement("insert into meta values(?,?,?)")) {
          m.setString(1, JSON.writeValueAsString(stats));
          m.setString(2, base);
          m.setString(3, ttl);
          m.executeUpdate();
        }
        db.commit();
      }
      if (replace == null) {
        try (var store = new ProjectStore(folder, true)) {
          if (ProjectStore.exists(folder)) throw new IOException("이미 데이터가 있습니다.");
          new KgIndex(store, temp);
        }
      } else {
        replace.publish(temp);
      }
      return stats;
    } finally {
      Files.deleteIfExists(temp);
    }
  }

  private static long ingest(
      Connection c, JsonParser p, String part, Schema schema, Map<Integer, JsonNode> citations)
      throws Exception {
    boolean node = part.equals("nodes");
    String[] keys =
        switch (part) {
          case "nodes" -> new String[] {"id", "type", "label"};
          case "edges" -> new String[] {"source", "property", "target"};
          case "values" -> new String[] {"source", "property", "value"};
          default -> throw new IOException("알 수 없는 KG 배열입니다. " + part);
        };
    String table = part.equals("values") ? "attrs" : part;
    try (var insert = c.prepareStatement("insert into " + table + " values(?,?,?,?,0)")) {
      long n = 0;
      while (p.nextToken() != JsonToken.END_ARRAY) {
        if (p.currentToken() != JsonToken.START_OBJECT)
          throw new IOException(part + " 항목의 형식을 확인하세요.");
        ObjectNode o = JSON.createObjectNode();
        while (p.nextToken() == JsonToken.FIELD_NAME) {
          String key = p.currentName();
          JsonToken token = p.nextToken();
          if (key.equals("row") && token == JsonToken.VALUE_NUMBER_INT) o.put(key, p.getIntValue());
          else if ((key.equals(keys[0]) || key.equals(keys[1]) || key.equals(keys[2]))
              && token == JsonToken.VALUE_STRING) o.put(key, p.getText());
          else throw new IOException(part + " " + (n + 1) + "번째 항목의 필드 오류 · " + key);
        }
        n++;
        int row = o.path("row").asInt(citations == null ? Math.toIntExact(n) : -1);
        if (row < 0) throw new IOException("근거 행 번호가 필요합니다.");
        for (int i = 0; i < 3; i++) insert.setString(i + 1, KnowledgeGraph.text(o, keys[i]));
        if (node) {
          String label = o.get("label").asText(), type = o.get("type").asText();
          if (!schema.classes.containsKey(type))
            throw new IllegalArgumentException("모델에 없는 개념입니다. " + type + " · " + row + "행");
          if (citations != null) {
            if (label.equals(type)) throw new IOException("개체명과 클래스명을 구분하세요.");
            KnowledgeGraph.cite(citations, row, label);
          }
        }
        insert.setInt(4, row);
        insert.addBatch();
        if (n % 2000 == 0) insert.executeBatch();
      }
      insert.executeBatch();
      return n;
    }
  }

  static String scalar(Connection c, String sql) throws SQLException {
    try (var s = c.createStatement();
        var r = s.executeQuery(sql)) {
      return r.next() ? r.getString(1) : null;
    }
  }

  private PreparedStatement query(String sql, Object... args) throws SQLException {
    var p = db.prepareStatement(sql);
    for (int i = 0; i < args.length; i++) p.setObject(i + 1, args[i]);
    return p;
  }

  private static final String NODE = "n.id,n.type,n.label,n.ref,n.rev,n.rowid";
  private static final String FLAGS =
      ",exists(select 1 from edges f where f.src=n.id),exists(select 1 from edges f where"
          + " f.dst=n.id)";

  private static Map<String, Object> node(ResultSet r) throws SQLException {
    return Map.of(
        "id",
        r.getString(1),
        "type",
        r.getString(2),
        "label",
        r.getString(3),
        "row",
        r.getInt(4),
        "rev",
        r.getInt(5),
        "seq",
        r.getLong(6),
        "out",
        r.getBoolean(7),
        "in",
        r.getBoolean(8));
  }

  private Map<String, Object> node(String id) throws Exception {
    try (var p = query("select " + NODE + FLAGS + " from nodes n where id=?", id);
        var r = p.executeQuery()) {
      if (!r.next()) throw new IllegalArgumentException("개체 ID를 확인하세요. " + id);
      return node(r);
    }
  }

  private static int limit(JsonNode q) {
    return Math.clamp(q.path("limit").asInt(12), 1, 40);
  }

  Object search(JsonNode q) throws Exception {
    var prefix = q.path("q").asText("").strip();
    var type = q.path("type").asText("");
    int limit = limit(q);
    String where = type.isEmpty() ? "" : "type=? and ";
    String after = q.path("after").asText(""), last = q.path("last").asText("");
    var results = new ArrayList<Object>();
    if (!prefix.isEmpty() && after.isEmpty()) {
      try (var p = query("select " + NODE + FLAGS + " from nodes n where id=?", prefix);
          var r = p.executeQuery()) {
        if (r.next() && (type.isEmpty() || r.getString(2).equals(type))) results.add(node(r));
      }
    }
    int take = limit - results.size();
    String sql =
        "select "
            + NODE
            + FLAGS
            + " from nodes n where "
            + where
            + "(label,id)>(?,?) and label<? and id<>? order by label,id limit ?";
    var args = new ArrayList<Object>();
    if (!type.isEmpty()) args.add(type);
    Collections.addAll(
        args,
        after.isEmpty() ? prefix : after,
        last,
        prefix + Character.toString(Character.MAX_CODE_POINT),
        prefix,
        take + 1);
    try (var p = query(sql, args.toArray());
        var r = p.executeQuery()) {
      while (r.next()) results.add(node(r));
    }
    boolean more = results.size() > limit;
    if (more) results.removeLast();
    return Map.of("items", results, "more", more);
  }

  private List<Object> attrs(String id, long after, int limit) throws SQLException {
    var rows = new ArrayList<Object>();
    try (var p =
            query(
                "select rowid,prop,val,ref,rev from attrs where src=? and rowid>? order by rowid"
                    + " limit ?",
                id,
                after,
                limit);
        var r = p.executeQuery()) {
      while (r.next())
        rows.add(
            Map.of(
                "seq",
                r.getLong(1),
                "source",
                id,
                "property",
                r.getString(2),
                "value",
                r.getString(3),
                "row",
                r.getLong(4),
                "rev",
                r.getInt(5)));
    }
    return rows;
  }

  Object page(JsonNode q) throws Exception {
    String id = KnowledgeGraph.text(q, "id");
    var root = node(id);
    int limit = limit(q);
    long after = q.path("after").asLong(0);
    var vertices = new LinkedHashMap<String, Map<String, Object>>();
    vertices.put(id, root);
    var edges = new ArrayList<Object>();
    String side = q.path("direction").asText("both");
    String out = "select rowid as seq,src,prop,dst,ref,rev from edges where src=? and rowid>?";
    String in = "select rowid as seq,src,prop,dst,ref,rev from edges where dst=? and rowid>?";
    String sql =
        switch (side) {
          case "out" -> out;
          case "in" -> in;
          case "both" -> out + " union all " + in + " and src<>?";
          default -> throw new IllegalArgumentException("방향 오류");
        };
    Object[] args =
        side.equals("both")
            ? new Object[] {id, after, id, after, id, limit + 1}
            : new Object[] {id, after, limit + 1};
    boolean more = false;
    try (var p = query(sql + " order by seq limit ?", args);
        var r = p.executeQuery()) {
      while (r.next()) {
        if (edges.size() == limit) {
          more = true;
          break;
        }
        String a = r.getString(2), b = r.getString(4), other = a.equals(id) ? b : a;
        if (!vertices.containsKey(other)) vertices.put(other, node(other));
        edges.add(
            Map.of(
                "seq",
                r.getLong(1),
                "source",
                a,
                "target",
                b,
                "property",
                r.getString(3),
                "row",
                r.getLong(5),
                "rev",
                r.getInt(6)));
      }
    }
    var values = attrs(id, q.path("valueAfter").asLong(0), limit + 1);
    boolean valueMore = values.size() > limit;
    if (valueMore) values.removeLast();
    return Map.of(
        "nodes",
        vertices.values(),
        "edges",
        edges,
        "values",
        values,
        "more",
        more,
        "valueMore",
        valueMore);
  }

  // One conditional UPDATE and its edit history commit together. Old tabs cannot overwrite new
  // changes.
  Object change(JsonNode q) throws Exception {
    String part = q.required("part").asText();
    long seq = q.required("seq").asLong(-1), rev = q.required("rev").asLong(-1);
    String next =
        KnowledgeGraph.text(
            q, part.equals("values") ? "value" : part.equals("edges") ? "target" : "label");
    String table, column;
    switch (part) {
      case "nodes" -> {
        table = "nodes";
        column = "label";
      }
      case "edges" -> {
        table = "edges";
        column = "dst";
      }
      case "values" -> {
        table = "attrs";
        column = "val";
      }
      default -> throw new IllegalArgumentException("지원하지 않는 수정입니다.");
    }
    db.setAutoCommit(false);
    try {
      String prev;
      try (var p = query("select * from " + table + " where rowid=? and rev=?", seq, rev);
          var r = p.executeQuery()) {
        if (!r.next()) throw new IllegalArgumentException("변경된 데이터입니다. 다시 조회하세요.");
        prev = r.getString(column);
        if (part.equals("values"))
          schema.check(
              "values",
              (String) node(r.getString("src")).get("type"),
              r.getString("prop"),
              next,
              seq);
        if (part.equals("edges") && !node(prev).get("type").equals(node(next).get("type")))
          throw new IllegalArgumentException("대상은 같은 개념의 다른 개체로만 바꿀 수 있습니다.");
      }
      try (var p =
          query(
              "update " + table + " set " + column + "=?,rev=rev+1 where rowid=? and rev=?",
              next,
              seq,
              rev)) {
        if (p.executeUpdate() != 1) throw new IOException("동시 수정 충돌");
      }
      try (var p =
          query(
              "insert into history(kind,seq,previous,updated) values(?,?,?,?)",
              part,
              seq,
              prev,
              next)) {
        p.executeUpdate();
      }
      store.persist(this, table, seq, prev);
      db.commit();
      return Map.of("rev", rev + 1, "revision", store.version);
    } catch (Exception e) {
      db.rollback();
      if (!store.version.equals(scalar(db, "select revision from studio"))) {
        db.close();
        store.recover();
        reopen();
      }
      throw e;
    } finally {
      db.setAutoCommit(true);
    }
  }

  void verifyData(Schema next) throws Exception {
    try (var st = db.createStatement()) {
      try (var r = st.executeQuery("select type,count(*) from nodes group by type")) {
        while (r.next())
          if (!next.classes.containsKey(r.getString(1)))
            throw new IOException(
                r.getString(1) + " 개념을 사용하는 개체 " + r.getLong(2) + "개가 있습니다. 개념을 유지하거나 데이터를 교체하세요.");
      }
      for (String table : List.of("edges", "attrs")) {
        boolean edge = table.equals("edges");
        try (var r =
            st.executeQuery(
                "select n.type,e.prop,"
                    + (edge ? "t.type" : "e.val")
                    + ",e.ref from "
                    + table
                    + " e left join nodes n on n.id=e.src"
                    + (edge ? " left join nodes t on t.id=e.dst" : ""))) {
          while (r.next())
            next.check(
                edge ? "edges" : "values",
                r.getString(1),
                r.getString(2),
                r.getString(3),
                r.getLong(4));
        }
      }
    }
  }

  void guard(String expected) throws IOException {
    if (!store.version.equals(expected))
      throw new IOException("다른 창에서 프로젝트를 변경했습니다. 새로고침 후 확인하세요.");
  }

  void restore() throws Exception {
    Path latest = store.latest();
    if (latest == null) throw new IOException("복구본이 없습니다.");
    var tmp = Files.createTempFile(store.folder, "restore-", ".tmp");
    try {
      Files.copy(latest, tmp, StandardCopyOption.REPLACE_EXISTING);
      publish(tmp);
    } finally {
      Files.deleteIfExists(tmp);
    }
  }

  // Candidate positions, types and evidence are verified by Draft.build before migration.
  Object sync(String nextTtl, JsonNode fallback, JsonNode facts, boolean confirm) throws Exception {
    var old = stats.has("facts") ? stats.get("facts") : fallback;
    if (old.equals(facts)
        && (stats.has("facts")
            || RDFParser.fromString(ttl)
                .lang(Lang.TURTLE)
                .toModel()
                .isIsomorphicWith(RDFParser.fromString(nextTtl).lang(Lang.TURTLE).toModel())))
      return Map.of("revision", store.version);
    Map<String, Map<String, String>> changes = new HashMap<>();
    var impact = new ArrayList<String>();
    for (int i = 0; i < facts.size(); i++) {
      var from = old.get(i);
      var to = facts.get(i);
      if (!from.path("selected").asBoolean()) continue;
      String kind = from.get("kind").asText(),
          a = from.get("name").asText().strip(),
          b = to.get("name").asText().strip();
      String table =
          switch (kind) {
            case "class" -> "nodes";
            case "relation" -> "edges";
            case "data" -> "attrs";
            default -> "";
          };
      if (!to.path("selected").asBoolean()) {
        impact.add(
            "제외 · "
                + (a.isBlank()
                    ? from.path("subject").asText() + " → " + from.path("object").asText()
                    : a));
        continue;
      }
      if (!table.isEmpty() && !a.equals(b)) {
        String col = table.equals("nodes") ? "type" : "prop";
        try (var p = query("select count(*) from " + table + " where " + col + "=?", a);
            var r = p.executeQuery()) {
          r.next();
          impact.add(a + " → " + b + " · " + r.getLong(1) + "건");
        }
        var rename = changes.computeIfAbsent(table, t -> new HashMap<>());
        if (rename.containsValue(b) || rename.putIfAbsent(a, b) != null)
          throw new IOException("중복 이름 변경을 확인하세요.");
      }
      if (!from.get("subject").equals(to.get("subject"))
          || !from.get("object").equals(to.get("object"))) impact.add(a + " · 연결 조건 변경");
    }
    if (!impact.isEmpty() && !confirm)
      return Map.of("impact", impact, "revision", store.version, "pending", true);
    var tmp = Files.createTempFile(store.folder, "migration-", ".tmp");
    try {
      store.copyTo(tmp);
      try (var c = connect(tmp)) {
        c.setAutoCommit(false);
        for (var entry : changes.entrySet()) {
          String t = entry.getKey(), col = t.equals("nodes") ? "type" : "prop";
          try (var p =
              c.prepareStatement("update " + t + " set " + col + "=? where " + col + "=?")) {
            String prefix = UUID.randomUUID().toString();
            for (int pass = 0; pass < 2; pass++)
              for (var e : entry.getValue().entrySet()) {
                p.setString(1, pass == 0 ? prefix + e.getKey() : e.getValue());
                p.setString(2, pass == 0 ? e.getKey() : prefix + e.getKey());
                p.executeUpdate();
              }
          }
        }
        var updated = (ObjectNode) stats.deepCopy();
        updated.set("facts", facts);
        var types = updated.putObject("types");
        var links = updated.putArray("links");
        try (var s = c.createStatement()) {
          try (var r = s.executeQuery("select type,count(*) from nodes group by type")) {
            while (r.next()) types.put(r.getString(1), r.getLong(2));
          }
          try (var r =
              s.executeQuery(
                  "select n.type,e.prop,t.type,count(*) from edges e join nodes n on n.id=e.src"
                      + " join nodes t on t.id=e.dst group by 1,2,3")) {
            while (r.next())
              links
                  .addObject()
                  .put("source", r.getString(1))
                  .put("property", r.getString(2))
                  .put("target", r.getString(3))
                  .put("count", r.getLong(4));
          }
        }
        try (var m = c.prepareStatement("update meta set stats=?,ttl=?")) {
          m.setString(1, updated.toString());
          m.setString(2, nextTtl);
          m.executeUpdate();
        }
        c.commit();
      }
      publish(tmp);
      return Map.of("revision", store.version);
    } finally {
      Files.deleteIfExists(tmp);
    }
  }

  String iri(String id) {
    return "<"
        + base
        + "Individual_"
        + URLEncoder.encode(id, StandardCharsets.UTF_8).replace("+", "%20")
        + ">";
  }

  private static String literal(String text) {
    return org.apache.jena.riot.out.NodeFmtLib.strNT(
        org.apache.jena.graph.NodeFactory.createLiteralString(text));
  }

  Object export(Path path) throws Exception {
    var parent = path.toAbsolutePath().getParent();
    var temp = Files.createTempFile(parent, "kg-export-", ".tmp");
    if (Files.exists(path)) {
      Files.delete(temp);
      throw new IOException("기존 파일은 덮어쓸 수 없습니다.");
    }
    try {
      db.setAutoCommit(false);
      try (var w = Files.newBufferedWriter(temp);
          var st = db.createStatement()) {
        w.write(ttl + "\n");
        try (var r = st.executeQuery("select id,type,label,ref,rev from nodes")) {
          while (r.next()) {
            var a = iri(r.getString(1));
            w.write(
                a
                    + " a <"
                    + OWL2.NamedIndividual.getURI()
                    + ">, <"
                    + schema.classes.get(r.getString(2))
                    + "> ; <"
                    + RDFS.label.getURI()
                    + "> "
                    + literal(r.getString(3))
                    + "@ko ; <urn:onto-studio:sourceEvidence> "
                    + literal(
                        stats.get("origin").asText()
                            + " · nodes "
                            + r.getLong(4)
                            + (r.getInt(5) > 0 ? " · 사용자 수정" : ""))
                    + " .\n");
          }
        }
        try (var r = st.executeQuery("select src,prop,dst from edges")) {
          while (r.next())
            w.write(
                iri(r.getString(1))
                    + " <"
                    + schema.edges.get(r.getString(2)).iri
                    + "> "
                    + iri(r.getString(3))
                    + " .\n");
        }
        try (var r = st.executeQuery("select src,prop,val from attrs")) {
          while (r.next()) {
            var p = schema.attrs.get(r.getString(2));
            w.write(
                iri(r.getString(1))
                    + " <"
                    + p.iri
                    + "> "
                    + literal(r.getString(3))
                    + "^^<"
                    + p.range
                    + "> .\n");
          }
        }
      } finally {
        db.rollback();
        db.setAutoCommit(true);
      }
      Files.move(temp, path);
      return Map.of("file", path.getFileName().toString(), "bytes", Files.size(path));
    } finally {
      Files.deleteIfExists(temp);
    }
  }
}
