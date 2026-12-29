import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;
import studio.onto.OntologyEngine;

class ConsumerTest {
  @Test
  void useLibrary() throws Exception {
    var engine = new OntologyEngine();
    var rows =
        engine.read(
            "example.txt", "도서: 구매할 수 있는 출판물".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    var review = engine.extract(rows);
    var approved = review.facts().getFirst().select(true);
    var model = engine.merge("", "https://example.org/books#", List.of(approved), false);
    assertTrue(
        engine
            .select(model.ttl(), "SELECT ?c WHERE { ?c a <http://www.w3.org/2002/07/owl#Class> }")
            .contains("books#"));
    assertFalse(engine.reason(model.ttl()).isEmpty());
  }
}
