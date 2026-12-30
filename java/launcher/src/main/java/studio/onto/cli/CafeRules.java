package studio.onto.cli;

import java.io.ByteArrayOutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.riot.*;
import org.apache.jena.riot.out.NodeFmtLib;
import org.apache.jena.shacl.ShaclValidator;
import org.apache.jena.shacl.Shapes;
import org.apache.jena.vocabulary.*;

/** Validate the asserted café graph and evaluate monthly VIP membership separately. */
final class CafeRules {
  private static final String SH = "http://www.w3.org/ns/shacl#";
  final Model graph;
  private final Resource order, item, menu;
  private final Property includes, refers, quantity, price;
  final Map<Resource, String> ids = new HashMap<>();
  private final Map<Resource, Set<Resource>> instances = new HashMap<>();

  static Map<String, Object> run(String ttl) throws Exception {
    return new CafeRules(ttl).evaluate();
  }

  private CafeRules(String ttl) {
    graph = RDFParser.fromString(ttl).lang(Lang.TURTLE).toModel();
    if (graph.contains(null, OWL.imports))
      throw new IllegalArgumentException("외부 모델 참조는 지원하지 않습니다.");
    order = entity("주문", OWL.Class);
    item = entity("주문항목", OWL.Class);
    menu = entity("메뉴", OWL.Class);
    includes = objectProperty("포함", order, item);
    refers = objectProperty("참조", item, menu);
    quantity = integerProperty("수량", item);
    price = integerProperty("판매가격", menu);
    String iri = includes.getURI();
    String base = iri.substring(0, Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/')) + 1);
    var prefix = base + "Individual_";
    for (var individual : graph.listSubjectsWithProperty(RDF.type, OWL2.NamedIndividual).toList()) {
      if (!individual.isURIResource() || !individual.getURI().startsWith(prefix))
        throw new IllegalArgumentException("카페 주문 개체의 IRI를 확인하세요.");
      ids.put(
          individual,
          URLDecoder.decode(
              individual.getURI().substring(prefix.length()), StandardCharsets.UTF_8));
    }
    // SHACL targetClass includes instances of subclasses such as drinks and desserts.
    for (var target : List.of(order, item, menu)) {
      var types = new LinkedHashSet<Resource>();
      var queue = new ArrayDeque<Resource>();
      queue.add(target);
      while (!queue.isEmpty()) {
        var current = queue.remove();
        if (!types.add(current)) continue;
        queue.addAll(graph.listSubjectsWithProperty(RDFS.subClassOf, current).toList());
      }
      var members = new HashSet<Resource>();
      for (var type : types)
        members.addAll(graph.listSubjectsWithProperty(RDF.type, type).toList());
      if (!ids.keySet().containsAll(members))
        throw new IllegalArgumentException("카페 개체 ID가 필요합니다.");
      instances.put(target, members);
    }
    if (instances.get(order).isEmpty())
      throw new IllegalArgumentException("현재 모델에 카페 주문 개체가 없습니다.");
  }

  Resource entity(String label, Resource kind) {
    var matches =
        graph.listSubjectsWithProperty(RDF.type, kind).toList().stream()
            .filter(
                r ->
                    r.isURIResource()
                        && r.listProperties(RDFS.label).toList().stream()
                            .anyMatch(s -> label.equals(s.getString())))
            .toList();
    if (matches.size() != 1)
      throw new IllegalArgumentException("카페 모델의 ‘" + label + "’ 이름과 유형을 확인하세요.");
    return matches.getFirst();
  }

  Property objectProperty(String name, Resource from, Resource to) {
    var p = entity(name, OWL.ObjectProperty);
    if (!p.hasProperty(RDFS.domain, from) || !p.hasProperty(RDFS.range, to))
      throw new IllegalArgumentException(name + " 관계의 정의역과 범위를 확인하세요.");
    return graph.createProperty(p.getURI());
  }

  Property integerProperty(String name, Resource from) {
    var p = entity(name, OWL.DatatypeProperty);
    if (!p.hasProperty(RDFS.domain, from) || !p.hasProperty(RDFS.range, XSD.integer))
      throw new IllegalArgumentException(name + " 속성의 정의역과 정수 자료형을 확인하세요.");
    return graph.createProperty(p.getURI());
  }

  private static String term(Resource resource) {
    return NodeFmtLib.strNT(resource.asNode());
  }

  private String shapes() {
    return """
           @prefix sh: <http://www.w3.org/ns/shacl#> .
           @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

           # 주문
           <urn:cafe:OrderShape> a sh:NodeShape ;
             sh:targetClass %1$s ;
             sh:property [ sh:path %4$s ;
               sh:minCount 1 ; sh:class %2$s ;
               sh:message "주문은 주문항목을 하나 이상 포함해야 합니다."@ko ] .

           # 주문항목
           <urn:cafe:ItemShape> a sh:NodeShape ;
             sh:targetClass %2$s ;
             sh:property [ sh:path %5$s ;
               sh:minCount 1 ; sh:maxCount 1 ; sh:class %3$s ;
               sh:message "주문항목은 메뉴 하나를 참조해야 합니다."@ko ] ;
             sh:property [ sh:path %6$s ;
               sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:integer ; sh:minInclusive 1 ;
               sh:message "주문항목의 수량은 1 이상의 정수 하나여야 합니다."@ko ] .

           # 메뉴와 하위 유형
           <urn:cafe:MenuShape> a sh:NodeShape ;
             sh:targetClass %3$s ;
             sh:property [ sh:path %7$s ;
               sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:integer ; sh:minInclusive 0 ;
               sh:message "메뉴의 판매가격은 0 이상의 정수 하나여야 합니다."@ko ] .
           """
        .formatted(
            term(order),
            term(item),
            term(menu),
            term(includes),
            term(refers),
            term(quantity),
            term(price));
  }

  static String serialize(Model m) {
    var output = new ByteArrayOutputStream();
    RDFDataMgr.write(output, m, Lang.TURTLE);
    return output.toString(StandardCharsets.UTF_8);
  }

  private void validate(Map<String, Object> output) {
    String text = shapes();
    var source = RDFParser.fromString(text).lang(Lang.TURTLE).toModel();
    var report = ShaclValidator.get().validate(Shapes.parse(source.getGraph()), graph.getGraph());
    var model = report.getModel();
    var violations = new ArrayList<Map<String, String>>();
    for (var result :
        model
            .listSubjectsWithProperty(RDF.type, model.createResource(SH + "ValidationResult"))
            .toList()) {
      var focus = result.getPropertyResourceValue(model.createProperty(SH + "focusNode"));
      var path = result.getPropertyResourceValue(model.createProperty(SH + "resultPath"));
      var value = result.getProperty(model.createProperty(SH + "value"));
      String display =
          value == null
              ? ""
              : value.getObject().isLiteral()
                  ? value.getString()
                  : ids.getOrDefault(value.getResource(), value.getResource().getURI());
      violations.add(
          Map.of(
              "id",
              ids.get(focus),
              "property",
              graph.getResource(path.getURI()).getProperty(RDFS.label).getString(),
              "value",
              display,
              "message",
              result.getProperty(model.createProperty(SH + "resultMessage")).getString()));
    }
    violations.sort(
        Comparator.comparing((Map<String, String> row) -> row.get("id"))
            .thenComparing(row -> row.get("property")));
    output.put("conforms", report.conforms());
    output.put("checked", instances.values().stream().flatMap(Set::stream).distinct().count());
    output.put("violations", violations);
    output.put("shapes", text);
    output.put("report", serialize(model));
  }

  private Map<String, Object> evaluate() throws Exception {
    var result = new LinkedHashMap<String, Object>();
    validate(result);
    try {
      result.put("vip", new VipRule(this).evaluate());
    } catch (IllegalArgumentException | java.time.DateTimeException e) {
      result.put("vipError", e.getMessage());
    }
    return result;
  }
}
