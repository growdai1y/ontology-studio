package studio.onto;

import static studio.onto.OntologyEngine.*;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.*;

final class Extraction {
  private static final Pattern PRIVATE =
      Pattern.compile(
          "(담당자|전화번호|휴대폰|연락처|이메일|전자우편|e-mail|email)\\s*[:：]|[\\w.+-]+@[\\w.-]+\\.\\w+|0\\d{1,2}[-"
              + " .]?\\d{3,4}[- .]?\\d{4}",
          Pattern.CASE_INSENSITIVE);
  private static final Pattern NEGATIVE =
      Pattern.compile("않|금지|불가|아니|제외|없다|말아야|못한다|하지 말|(?:^|\\s)(?:안|못)\\s|해선 안|해서는 안|불허");
  private static final Pattern ISA =
      Pattern.compile(
          "^(.{1,45}?)[은는이가] (.{1,45}?)(?:의 (?:하위 (?:개념|유형|클래스)|일종)|에 속하는 하위 개념)(?:이다|입니다)$");
  private static final Pattern REL =
      Pattern.compile(
          "^(.{1,45}?)[은는이가] (?:(?:(?:하나|한 개|\\d+개) 이상의?|최소 \\d+개의?) )?(.{1,45}?)[을를]"
              + " (생성|포함|작성|관리|요청|등록|소유|처리|발급|구매|승인|조회|보유|사용|담당|참조|지정|정산)(?:한다|합니다|할 수 있다|해야 한다|하여야"
              + " 한다)$");
  private static final Pattern DATA =
      Pattern.compile("^(.{1,45}?)의 (.{1,45}?)[은는이가] ([\\w가-힣]+?)(?:이다|입니다)$");
  private static final Pattern TERM =
      Pattern.compile("^([가-힣A-Za-z][가-힣\\w ]{0,40})\\s*[:：]\\s*(.{2,300})$");
  private final Map<List<String>, List<Evidence>> grouped = new LinkedHashMap<>();
  private final Set<Integer> used = new HashSet<>();
  private final List<String> snippets = new ArrayList<>();
  private final List<Row> rows;
  private final Map<List<String>, String> descriptions = new HashMap<>();
  private boolean aiOnly;
  // Explicit columns and recognized grammar constrain proposals, never create them.
  private final Map<List<String>, List<String>> anchors = new HashMap<>();

  Extraction(List<Row> rows) {
    this.rows = rows;
  }

  static String clean(String v) {
    return v == null
        ? ""
        : Normalizer.normalize(v.strip(), Normalizer.Form.NFC).replaceAll("\\s+", " ");
  }

  static String datatype(String v) {
    return switch (clean(v)
        .toLowerCase(Locale.ROOT)
        .replaceFirst("^xsd:", "")
        .split("\\(", -1)[0]) {
      case "string", "varchar", "varchar2", "nvarchar", "text", "char", "문자열" -> "string";
      case "int", "integer", "bigint", "정수" -> "integer";
      case "numeric", "number", "decimal", "실수" -> "decimal";
      case "timestamp", "datetime" -> "dateTime";
      case "날짜", "date" -> "date";
      case "bool", "boolean" -> "boolean";
      case "double" -> "double";
      default -> "";
    };
  }

  private static String cell(List<String> cells, int k) {
    return k < 0 || k >= cells.size() ? "" : clean(cells.get(k));
  }

  private static int idx(List<String> h, String... keys) {
    var options = Arrays.asList(keys);
    for (int i = 0; i < h.size(); i++) if (options.contains(h.get(i))) return i;
    return -1;
  }

  private record Header(
      int body, int kind, int a, int b, int name, int description, String mode, boolean scope) {
    static Header detect(List<String> c) {
      var h = c.stream().map(v -> v.replaceAll("\\s", "").toLowerCase(Locale.ROOT)).toList();
      int body = idx(h, "요구사항내용", "요구사항", "업무규칙", "본문", "요구사항설명"),
          k = idx(h, "유형", "kind", "구분"),
          a = idx(h, "시작", "주어", "도메인", "domain", "테이블명", "테이블", "엔티티명", "엔티티", "클래스명"),
          b = idx(h, "대상", "목적어", "range", "상위클래스", "데이터타입", "자료형", "타입"),
          name = idx(h, "이름", "용어", "용어명", "표준용어명", "컬럼명", "컬럼", "속성명", "명칭", "관계명", "name"),
          desc = idx(h, "설명", "정의", "용어정의", "비고", "description");
      if (body < 0 && (name < 0 || k < 0 && desc < 0 && (a < 0 || b < 0))) return null;
      String mode =
          k >= 0 ? "" : a >= 0 && b >= 0 ? (h.contains("관계명") ? "relation" : "data") : "class";
      return new Header(
          body,
          k,
          a,
          b,
          name,
          desc,
          mode,
          mode.equals("data") && Set.of("테이블명", "테이블", "엔티티", "엔티티명").contains(cell(h, a)));
    }
  }

  private void add(
      int i, String kind, String s, String p, String o, String desc, String origin, String line) {
    kind =
        switch (clean(kind).replace(" ", "")) {
          case "클래스", "개념", "class" -> "class";
          case "상속", "subclass" -> "subclass";
          case "관계", "객체속성", "relation" -> "relation";
          case "속성", "데이터속성", "data" -> "data";
          default -> "";
        };
    if (kind.isEmpty()) return;
    s = kind.equals("class") ? "" : clean(s);
    p = kind.equals("subclass") ? "" : clean(p);
    o = kind.equals("class") ? "" : kind.equals("data") ? datatype(o) : clean(o);
    if (!kind.equals("class") && (s.isEmpty() || o.isEmpty())
        || !kind.equals("subclass") && p.isEmpty()) return;
    if (s.length() > 96 || p.length() > 96 || o.length() > 96 || desc.length() > 1500) return;
    var key = List.of(Integer.toString(i), kind, s, p, o);
    var anchorKey = List.of(Integer.toString(i), clean(line));
    if (aiOnly && !origin.equals("AI")) {
      if (origin.equals("표") || !kind.equals("class"))
        anchors.put(anchorKey, List.of(kind, s, p, o, origin));
      if (!desc.isBlank()) descriptions.put(key, clean(desc));
      return;
    }
    if (origin.equals("AI")) {
      var explicit = anchors.get(anchorKey);
      if (explicit != null && (explicit.get(4).equals("표") || !kind.equals("class"))) {
        if (!kind.equals(explicit.get(0))
            || !s.equals(explicit.get(1))
            || !o.equals(explicit.get(3))) return;
        if (kind.equals("relation") && explicit.get(4).equals("규칙")) {
          if (!explicit.get(2).equals(o + " " + p)) return;
        } else if (!p.equals(explicit.get(2))) return;
      }
      if (kind.equals("data") && explicit == null) {
        String type = o;
        if (Arrays.stream(line.split("[^가-힣a-zA-Z0-9:]+"))
            .map(t -> datatype(t.replaceFirst("(이다|입니다)$", "")))
            .noneMatch(type::equals)) return;
      }
      desc = descriptions.getOrDefault(key, "");
      if (!line.contains(s)
          || !line.contains(p)
          || !kind.equals("data") && !line.contains(o)
          || NEGATIVE.matcher(line).find()) return;
      if (kind.equals("subclass") && !line.matches(".*(하위|일종|세부 유형|종류|상속|subclass).*")) return;
    }
    Row row = rows.get(i);
    grouped
        .computeIfAbsent(List.of(kind, s, p, o, clean(desc)), ignored -> new ArrayList<>())
        .add(new Evidence(row.file(), row.location(), origin, line));
    used.add(i);
    if (grouped.size() > 500) throw new IllegalArgumentException("후보 500개 초과");
  }

  private static String[] sentences(String s) {
    return s.split("(?<!\\d)\\.|\\.(?!\\d)|[!?。\\n]");
  }

  private void prose(int i, String text) {
    snippets.set(i, text);
    for (String raw : sentences(text)) {
      String line = clean(raw).replaceFirst("^(?:[-•]|\\[?REQ[-_ ]?\\d+\\]?[:.\\s]*)\\s*", "");
      if (line.length() > 300 || NEGATIVE.matcher(line).find()) continue;
      var m = ISA.matcher(line);
      if (m.matches()) {
        add(i, "subclass", m.group(1), "", m.group(2), "", "규칙", raw);
        continue;
      }
      m = REL.matcher(line);
      if (m.matches()) {
        add(i, "relation", m.group(1), m.group(2) + " " + m.group(3), m.group(2), "", "규칙", raw);
        continue;
      }
      m = DATA.matcher(line);
      if (m.matches()) {
        add(i, "data", m.group(1), m.group(2), m.group(3), "", "규칙", raw);
        continue;
      }
      m = TERM.matcher(line);
      if (m.matches()) add(i, "class", "", m.group(1), "", m.group(2), "규칙", raw);
    }
  }

  Review run(List<Suggestion> ai, boolean aiOnly) {
    this.aiOnly = aiOnly;
    Header header = null;
    List<String> headings = List.of();
    String section = "";
    for (int i = 0; i < rows.size(); i++) {
      var row = rows.get(i);
      var cells = row.cells();
      snippets.add("");
      String group = row.file() + "|" + row.location().split(" · ")[0].replaceFirst("^\\d+행$", "");
      if (!section.equals(group)) {
        section = group;
        header = null;
      }
      if (PRIVATE.matcher(String.join(" ", cells)).find()) continue;
      if (cells.size() == 1) {
        prose(i, cells.getFirst());
        continue;
      }
      Header detected = Header.detect(cells);
      if (detected != null) {
        header = detected;
        headings = cells;
        used.add(i);
        continue;
      }
      if (header == null) continue;
      if (header.body >= 0) {
        prose(i, cell(cells, header.body));
        continue;
      }
      var labels = headings;
      String line =
          IntStream.of(header.kind, header.name, header.a, header.b, header.description)
              .filter(j -> j >= 0)
              .sorted()
              .mapToObj(j -> (aiOnly ? cell(labels, j) + "=" : "") + cell(cells, j))
              .collect(Collectors.joining(" | "));
      snippets.set(i, line);
      String subject = cell(cells, header.a), name = cell(cells, header.name);
      if (!aiOnly && header.scope && !name.isBlank()) name = subject + "." + name;
      add(
          i,
          header.mode.isEmpty() ? cell(cells, header.kind) : header.mode,
          subject,
          name,
          cell(cells, header.b),
          cell(cells, header.description),
          "표",
          line);
    }
    for (var fact : ai) {
      int i = fact.row();
      if (i < 0 || i >= rows.size()) throw new IllegalArgumentException("AI 후보 행 ID 오류");
      var snippet = snippets.get(i);
      boolean table =
          anchors.containsKey(List.of(Integer.toString(i), clean(snippet)))
              && rows.get(i).cells().size() > 1;
      for (String line : table ? new String[] {snippet} : sentences(snippet))
        if (!line.isBlank())
          add(i, fact.kind(), fact.subject(), fact.name(), fact.object(), "", "AI", line);
    }
    var facts =
        grouped.entrySet().stream()
            .map(
                e -> {
                  var k = e.getKey();
                  return new Candidate(
                      k.get(0),
                      k.get(1),
                      k.get(2),
                      k.get(3),
                      k.get(4),
                      List.copyOf(e.getValue()),
                      false);
                })
            .toList();
    return new Review(
        facts,
        IntStream.range(0, rows.size()).filter(i -> !used.contains(i)).boxed().toList(),
        List.copyOf(snippets));
  }
}
