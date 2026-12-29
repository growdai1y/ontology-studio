package studio.onto;

import static org.junit.jupiter.api.Assertions.*;
import static studio.onto.OntologyEngine.*;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class EngineTest {
  final OntologyEngine api = new OntologyEngine();
  final Path samples = Path.of("src/test/resources");

  @Test
  void lifecycle(@TempDir Path dir) throws Exception {
    var rows = new ArrayList<>(api.read(samples.resolve("requirements.txt")));
    rows.addAll(api.read(samples.resolve("dictionary.csv")));
    var review = api.extract(rows);
    assertEquals(11, review.facts().size());
    assertEquals(List.of(7), review.missed());
    var candidates = review.facts().stream().map(c -> c.select(true)).toList();
    var m = api.merge("", DEFAULT_BASE, candidates, false);
    assertTrue(m.ttl().contains("우수 회원"));
    assertEquals(0, api.merge(m.ttl(), DEFAULT_BASE, candidates, false).added());
    assertEquals(true, api.reason(m.ttl()).get("consistent"));
    assertTrue(
        api.select(m.ttl(), "SELECT ?c WHERE {?c a <http://www.w3.org/2002/07/owl#Class>}")
            .contains("Class_"));
    api.replaceGraph(dir, "urn:test:model", m.ttl());
    assertTrue(api.readGraph(dir, "urn:test:model").contains("우수 회원"));
  }

  @Test
  void designOnlyIncludesGroundedAiRows() throws Exception {
    var rows = api.read(samples.resolve("requirements.txt"));
    assertTrue(api.design(rows, List.of()).facts().isEmpty());
    var draft =
        api.design(
            rows,
            List.of(
                new Suggestion(0, "class", "", "회원", ""),
                new Suggestion(3, "relation", "회원", "작성", "구매 신청"),
                new Suggestion(3, "relation", "회원", "삭제", "구매 신청"),
                new Suggestion(7, "relation", "관리자", "삭제", "재고")));
    assertEquals(2, draft.facts().size());
    assertTrue(draft.facts().getFirst().description().contains("온라인 서점"));
    assertTrue(
        draft.facts().stream()
            .flatMap(v -> v.evidence().stream())
            .allMatch(e -> e.origin().equals("AI")));
    assertTrue(draft.missed().contains(1));
  }

  @Test
  void mustRespectDirectionAndDatatype() throws Exception {
    var rows =
        List.of(
            new Row("req", "1", List.of("REQ-001 회원은 주문을 생성한다.")),
            new Row("req", "2", List.of("음료는 메뉴의 하위 유형이다.")),
            new Row("data.csv", "1행", List.of("클래스명", "속성명", "자료형")),
            new Row("data.csv", "2행", List.of("주문", "주문시각", "dateTime")));
    var review =
        api.design(
            rows,
            List.of(
                new Suggestion(0, "relation", "주문", "생성", "회원"),
                new Suggestion(1, "subclass", "메뉴", "", "음료"),
                new Suggestion(3, "data", "주문", "주문시각", "integer"),
                new Suggestion(3, "data", "주문", "주문시각", "dateTime")));
    assertEquals(1, review.facts().size());
    assertEquals("dateTime", review.facts().getFirst().object());
  }

  @Test
  void inference() throws Exception {
    String ttl = Files.readString(samples.resolve("hermit.ttl"));
    var r = api.reason(ttl);
    assertTrue(r.get("extra").toString().contains("#VIP"));
    assertEquals(3, api.explain(ttl, "https://example.org/shop#Invalid").size());
    assertEquals(5, api.explain(Files.readString(samples.resolve("consistency.ttl")), null).size());
    assertFalse(
        api.validate(
                "<urn:o> a <https://example.org/shop#Order> .",
                Files.readString(samples.resolve("order-shapes.ttl")))
            .conforms());
  }

  @Test
  void safeguards() {
    var rows = List.of(new Row("f", "1", List.of("고객은 주문을 생성하지 않는다.")));
    assertTrue(
        api.extract(rows, List.of(new Suggestion(0, "relation", "고객", "생성", "주문")))
            .facts()
            .isEmpty());
    var self = new Candidate("subclass", "회원", "", "회원", "", List.of(), true);
    assertThrows(
        IllegalArgumentException.class, () -> api.merge("", DEFAULT_BASE, List.of(self), false));
    assertThrows(
        IllegalArgumentException.class,
        () -> api.reason("<urn:o> <http://www.w3.org/2002/07/owl#imports> <urn:x> ."));
  }
}
