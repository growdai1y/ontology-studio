package studio.onto.cli;

import static studio.onto.cli.Main.JSON;

import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.apache.jena.query.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.tdb2.TDB2Factory;
import org.apache.jena.tdb2.sys.TDBInternal;
import org.apache.jena.vocabulary.*;

/**
 * TDB2 owns the RDF dataset and its lossless source records, including row IDs and edit history.
 */
final class ProjectStore implements AutoCloseable {
  static final String ONT = "urn:studio:ontology",
      DATA = "urn:studio:data",
      PROV = "urn:studio:provenance",
      INFERRED = "urn:studio:inferred",
      SHAPES = "urn:studio:shapes";
  static final List<String> TABLES = List.of("meta", "nodes", "edges", "attrs", "history");
  static final int BLOCK = 512;
  final Path folder, cache, tdb, backups;
  final FileChannel lock;
  String version;

  static boolean exists(Path dir) {
    return Files.exists(dir.resolve(KgIndex.FILE)) || Files.isDirectory(dir.resolve("tdb2"));
  }

  ProjectStore(Path dir) throws Exception {
    this(dir, false);
  }

  ProjectStore(Path dir, boolean fresh) throws Exception {
    folder = dir;
    cache = dir.resolve(KgIndex.FILE);
    tdb = dir.resolve("tdb2");
    backups = dir.resolve("snapshots");
    for (var p : List.of(cache, tdb, backups, dir.resolve("project.lock")))
      if (Files.isSymbolicLink(p)) throw new IOException("프로젝트 경로의 심볼릭 링크는 사용할 수 없습니다.");
    if (!fresh && !exists(dir)) throw new IOException("먼저 데이터를 가져오세요.");
    lock =
        FileChannel.open(
            dir.resolve("project.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
    try {
      if (lock.tryLock() == null) throw new IOException("다른 Studio에서 열려 있는 프로젝트입니다.");
    } catch (Exception e) {
      lock.close();
      throw e;
    }
  }

  public void close() throws IOException {
    lock.close();
  }

  interface Work<T> {
    T run(Dataset ds) throws Exception;
  }

  <T> T transaction(ReadWrite mode, Work<T> body) throws Exception {
    if (mode != ReadWrite.WRITE || Files.exists(tdb)) return access(tdb, mode, body);
    // Never publish an empty or partially built store on the first import.
    Path stage = Files.createTempDirectory(folder, "tdb2-build-");
    try {
      T result = access(stage, mode, body);
      Files.move(stage, tdb);
      return result;
    } finally {
      if (Files.exists(stage)) LocalValidation.cleanup(stage);
    }
  }

  private <T> T access(Path path, ReadWrite mode, Work<T> body) throws Exception {
    var ds = TDB2Factory.connectDataset(path.toAbsolutePath().toString());
    try {
      ds.begin(mode);
      try {
        var result = body.run(ds);
        if (mode == ReadWrite.WRITE) ds.commit();
        return result;
      } finally {
        ds.end();
      }
    } finally {
      TDBInternal.expel(ds.asDatasetGraph());
    }
  }

  // Chunking preserves original lexical forms, source rows and revision numbers without loading a
  // whole graph into memory. One edit rewrites only its row block and the tail of the history.
  static String read(Model m, String key) {
    var st = m.getResource(PROV).getProperty(m.createProperty(PROV + ":" + key));
    return st == null ? null : st.getString();
  }

  static void put(Model m, String key, String text) {
    var p = m.createProperty(PROV + ":" + key);
    m.getResource(PROV).removeAll(p).addProperty(p, text);
  }

  boolean recover() throws Exception {
    if (!Files.isDirectory(tdb)) return false;
    return transaction(
        ReadWrite.READ,
        ds -> {
          var records = ds.getNamedModel(PROV);
          version = read(records, "revision");
          if (version == null) {
            if (!ds.isEmpty() || !Files.isRegularFile(cache))
              throw new IOException("프로젝트 저장소 메타데이터가 없습니다.");
            return false;
          }
          if (Files.isRegularFile(cache)) {
            try (var c = KgIndex.connect(cache)) {
              boolean ok = version.equals(KgIndex.scalar(c, "select revision from studio"));
              for (String table : TABLES)
                ok &=
                    Objects.equals(
                        read(records, table), KgIndex.scalar(c, "select count(*) from " + table));
              if (ok) return true;
            } catch (SQLException ignored) {
              /* rebuild below */
            }
          }
          if (Files.exists(cache)) {
            Files.createDirectories(backups);
            Files.copy(cache, backups.resolve("recovered-" + UUID.randomUUID() + ".bak"));
          }
          Path tmp = Files.createTempFile(folder, "rebuild-", ".tmp");
          try {
            try (var c = KgIndex.connect(tmp);
                var st = c.createStatement()) {
              c.setAutoCommit(false);
              KgIndex.tables(st);
              for (String table : TABLES) {
                long n = Long.parseLong(read(records, table));
                try (var ins =
                    c.prepareStatement(
                        "insert into "
                            + table
                            + " values("
                            + (table.equals("meta") ? "?,?,?" : "?,?,?,?,?")
                            + ")")) {
                  for (long b = 0; b < n; b += BLOCK) {
                    var block = JSON.readTree(read(records, table + ":" + b));
                    if (block.size() != Math.min(BLOCK, n - b))
                      throw new IOException("프로젝트 원본 행이 누락되었습니다.");
                    for (var row : block) {
                      int i = 1;
                      for (var v : row) ins.setString(i++, v.asText());
                      ins.addBatch();
                    }
                    ins.executeBatch();
                  }
                }
              }
              KgIndex.indexes(st);
              mark(c, version);
              c.commit();
            }
            Files.move(tmp, cache, StandardCopyOption.REPLACE_EXISTING);
          } finally {
            Files.deleteIfExists(tmp);
          }
          return true;
        });
  }

  static void mark(Connection c, String token) throws Exception {
    try (var s = c.createStatement()) {
      s.execute("create table if not exists studio(revision text)");
      // Any out-of-band change invalidates this cache. The next open preserves
      // the changed file and restores the authoritative TDB2 revision.
      for (String t : TABLES)
        for (String op : List.of("insert", "update", "delete")) {
          s.execute(
              "create trigger if not exists dirty_"
                  + t
                  + "_"
                  + op
                  + " after "
                  + op
                  + " on "
                  + t
                  + " begin update studio set revision=null where revision is not null; end");
        }
      s.execute("delete from studio");
      try (var p = c.prepareStatement("insert into studio values(?)")) {
        p.setString(1, token);
        p.executeUpdate();
      }
    }
  }

  static Resource individual(Model m, KgIndex k, String id) {
    String iri = k.iri(id);
    return m.createResource(iri.substring(1, iri.length() - 1));
  }

  static void triple(
      KgIndex k, Model m, Model inferred, String table, java.sql.ResultSet r, String before)
      throws Exception {
    String key = r.getString(2), value = r.getString(3);
    var s = individual(m, k, r.getString(1));
    switch (table) {
      case "nodes" -> {
        if (before == null) {
          var cls = k.schema.classes.get(key);
          s.addProperty(RDF.type, OWL2.NamedIndividual)
              .addProperty(RDF.type, m.createResource(cls));
          for (String sup : k.schema.parents.get(key))
            if (!cls.equals(sup)) inferred.add(s, RDF.type, inferred.createResource(sup));
        } else m.remove(s, RDFS.label, m.createLiteral(before, "ko"));
        s.addProperty(RDFS.label, value, "ko");
      }
      case "edges" -> {
        var p = m.createProperty(k.schema.edges.get(key).iri());
        if (before != null) m.remove(s, p, individual(m, k, before));
        s.addProperty(p, individual(m, k, value));
      }
      case "attrs" -> {
        var prop = k.schema.attrs.get(key);
        var p = m.createProperty(prop.iri());
        if (before != null) m.remove(s, p, m.createTypedLiteral(before, prop.range()));
        var literal = m.createTypedLiteral(value, prop.range());
        if (before != null && m.contains(s, p, literal))
          throw new IllegalArgumentException("RDF 변환 후 중복되는 값입니다.");
        s.addProperty(p, literal);
      }
    }
  }

  void persist(KgIndex k, String changed, long seq, String before) throws Exception {
    String next = UUID.randomUUID().toString();
    transaction(
        ReadWrite.WRITE,
        ds -> {
          if (changed == null) {
            for (String g : List.of(ONT, DATA, PROV, INFERRED, SHAPES)) ds.removeNamedModel(g);
            RDFParser.fromString(k.ttl).lang(Lang.TURTLE).parse(ds.getNamedModel(ONT));
          }
          var m = ds.getNamedModel(DATA);
          var records = ds.getNamedModel(PROV);
          var inferred = ds.getNamedModel(INFERRED);
          for (String table : TABLES) {
            if (changed != null && !table.equals(changed) && !table.equals("history")) continue;
            long n = Long.parseLong(KgIndex.scalar(k.db, "select count(*) from " + table));
            put(records, table, "" + n);
            long id = table.equals("history") ? n : seq;
            long start = changed == null ? 0 : ((id - 1) / BLOCK) * BLOCK;
            try (var st = k.db.createStatement();
                var r =
                    st.executeQuery(
                        "select * from "
                            + table
                            + " where rowid>"
                            + start
                            + (changed == null ? "" : " and rowid<=" + (start + BLOCK))
                            + " order by rowid")) {
              int cols = r.getMetaData().getColumnCount();
              var block = JSON.createArrayNode();
              long pos = start;
              while (r.next()) {
                var row = block.addArray();
                for (int c = 1; c <= cols; c++) row.add(r.getString(c));
                pos++;
                if (!table.equals("history")
                    && !table.equals("meta")
                    && (changed == null || pos == seq)) triple(k, m, inferred, table, r, before);
                if (block.size() == BLOCK || pos == n) {
                  put(records, table + ":" + (pos - block.size()), block.toString());
                  block.removeAll();
                }
              }
            }
          }
          long expected =
              3L * k.stats.path("nodes").asLong()
                  + k.stats.path("edges").asLong()
                  + k.stats.path("values").asLong();
          if (changed == null && m.size() != expected)
            throw new IOException("RDF 변환 후 중복되는 값이 있습니다. 개체 ID와 자료형을 확인하세요.");
          // The SQL file is either private or inside an edit transaction. A cache
          // failure must abort this write before the authoritative dataset commits.
          mark(k.db, next);
          put(records, "revision", next);
          return null;
        });
    version = next;
  }

  Path latest() throws IOException {
    if (!Files.isDirectory(backups, LinkOption.NOFOLLOW_LINKS)) return null;
    try (var files = Files.list(backups)) {
      return files
          .filter(
              p ->
                  p.getFileName().toString().matches("[0-9]{13}-[a-f0-9-]{36}[.]sqlite")
                      && Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS))
          .max(Comparator.naturalOrder())
          .orElse(null);
    }
  }

  boolean hasBackup() {
    try {
      return latest() != null;
    } catch (IOException e) {
      return false;
    }
  }

  void copyTo(Path tmp) throws Exception {
    try (var c = KgIndex.connect(cache);
        var st = c.prepareStatement("vacuum into ?")) {
      st.setString(1, tmp.toAbsolutePath().toString());
      st.execute();
    }
  }

  void snapshot() throws Exception {
    Files.createDirectories(backups);
    Path tmp = Files.createTempFile(backups, "copy-", ".tmp");
    try {
      copyTo(tmp);
      Files.move(
          tmp, backups.resolve(System.currentTimeMillis() + "-" + UUID.randomUUID() + ".sqlite"));
    } finally {
      Files.deleteIfExists(tmp);
    }
  }
}
