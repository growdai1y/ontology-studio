package studio.onto;

import static studio.onto.Extraction.clean;
import static studio.onto.OntologyEngine.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.vocabulary.*;

final class Merger {
  final Model m;
  final String base;
  final boolean quote;
  final long before;
  final Set<Resource> original = new HashSet<>();
  final Set<String> impact = new LinkedHashSet<>(),
      linked = new LinkedHashSet<>(),
      declared = new HashSet<>();
  final Map<String, Set<Resource>> labels = new HashMap<>();
  final Property source = ResourceFactory.createProperty("urn:onto-studio:sourceEvidence");

  Merger(Model model, String base, boolean quote) {
    this.m = model;
    this.base = base;
    this.quote = quote;
    before = m.size();
    original.addAll(m.listSubjects().toList());
    for (var st : m.listStatements(null, RDFS.label, (RDFNode) null).toList())
      if (st.getSubject().isURIResource() && st.getObject().isLiteral())
        labels.computeIfAbsent(clean(st.getString()), k -> new HashSet<>()).add(st.getSubject());
  }

  void label(Resource r, String name) {
    m.add(r, RDFS.label, m.createLiteral(name, "ko"));
    labels.computeIfAbsent(name, k -> new HashSet<>()).add(r);
  }

  Resource entity(String raw, Resource kind) {
    String name = clean(raw);
    if (name.isBlank() || name.length() > 96)
      throw new IllegalArgumentException("이름을 1~96자로 입력하세요.");
    var found =
        labels.getOrDefault(name, Set.of()).stream()
            .filter(a -> m.contains(a, RDF.type, kind))
            .toList();
    if (found.size() > 1) throw new IllegalArgumentException("같은 이름이 여러 개입니다. " + name);
    if (!found.isEmpty()) return found.getFirst();
    String iri =
        base
            + kind.getLocalName()
            + "_"
            + URLEncoder.encode(name, StandardCharsets.UTF_8).replace("+", "%20");
    var node = m.createResource(iri);
    if (m.containsResource(node)) throw new IllegalArgumentException("IRI 충돌 " + iri);
    m.add(node, RDF.type, kind);
    label(node, name);
    return node;
  }

  Resource cls(String name) {
    return entity(name, OWL.Class);
  }

  void constrain(Resource id, Property p, Resource value) {
    var values = m.listObjectsOfProperty(id, p).toList();
    if (values.stream().anyMatch(v -> !v.equals(value)))
      throw new IllegalArgumentException("기존 정의역 또는 범위와 충돌합니다. " + id);
    if (original.contains(id) && values.isEmpty()) impact.add(id.getURI());
    m.add(id, p, value);
  }

  Resource map(Candidate v) {
    if ("class".equals(v.kind())) {
      declared.add(clean(v.name()));
      return cls(v.name());
    }
    Resource a = cls(v.subject());
    linked.add(clean(v.subject()));
    if ("subclass".equals(v.kind())) {
      var b = cls(v.object());
      linked.add(clean(v.object()));
      var queue = new ArrayDeque<Resource>();
      queue.add(b);
      var seen = new HashSet<Resource>();
      while (!queue.isEmpty()) {
        var t = queue.remove();
        if (t.equals(a)) throw new IllegalArgumentException("순환 상속입니다.");
        if (seen.add(t))
          for (var parent : m.listObjectsOfProperty(t, RDFS.subClassOf).toList())
            if (parent.isURIResource()) queue.add(parent.asResource());
      }
      m.add(a, RDFS.subClassOf, b);
      return a;
    }
    boolean data = "data".equals(v.kind());
    if (!data && !"relation".equals(v.kind())) throw new IllegalArgumentException("후보 유형 오류");
    Resource b;
    var id = entity(v.name(), data ? OWL.DatatypeProperty : OWL.ObjectProperty);
    if (data) {
      var dt = Extraction.datatype(v.object());
      if (dt.isEmpty()) throw new IllegalArgumentException("자료형 오류");
      if (dt.equals("date")) {
        dt = "string";
        m.add(
            id,
            RDFS.comment,
            m.createLiteral("원본 자료형 date · OWL 2 DL 호환을 위해 날짜만 있는 값은 xsd:string으로 저장합니다.", "ko"));
      }
      b = m.createResource(XSD.NS + dt);
    } else {
      b = cls(v.object());
      linked.add(clean(v.object()));
    }
    constrain(id, RDFS.domain, a);
    constrain(id, RDFS.range, b);
    return id;
  }

  Merge apply(List<Candidate> facts) {
    for (var type : m.listObjectsOfProperty(source, RDF.type).toList())
      if (!type.equals(OWL.AnnotationProperty)) throw new IllegalArgumentException("근거 IRI 충돌");
    for (int i = 0; i < facts.size(); i++) {
      Candidate v = facts.get(i);
      if (!v.selected()) continue;
      try {
        Resource id = map(v);
        if (!"subclass".equals(v.kind()) && !clean(v.description()).isEmpty())
          m.add(id, RDFS.comment, m.createLiteral(clean(v.description()), "ko"));
        if (v.evidence() != null)
          for (Evidence e : v.evidence()) {
            m.add(source, RDF.type, OWL.AnnotationProperty);
            label(source, "산출물 근거");
            String line =
                String.join(
                    " · ",
                    e.file(),
                    e.location(),
                    e.origin(),
                    v.kind(),
                    String.join(
                        " → ",
                        List.of(clean(v.subject()), clean(v.name()), clean(v.object())).stream()
                            .filter(t -> !t.isBlank())
                            .toList()));
            if (quote && e.line() != null) line += " · 원문 " + e.line();
            m.add(id, source, line);
          }
      } catch (IllegalArgumentException ex) {
        throw new IllegalArgumentException((i + 1) + "행 · " + ex.getMessage(), ex);
      }
    }
    linked.removeAll(declared);
    return new Merge(encode(m), m.size() - before, linked, impact);
  }
}
