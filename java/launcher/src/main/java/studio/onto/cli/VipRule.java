package studio.onto.cli;

import java.math.BigInteger;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.apache.jena.rdf.model.*;
import org.apache.jena.reasoner.rulesys.GenericRuleReasoner;
import org.apache.jena.reasoner.rulesys.Rule;
import org.apache.jena.riot.out.NodeFmtLib;
import org.apache.jena.vocabulary.*;

/** Evaluate a fixed, trusted SWRL rule against one calendar month's isolated facts. */
final class VipRule {
  private static final int LIMIT = 100000;
  private static final String S = "http://www.w3.org/2003/11/swrl#";
  private static final String GE = "http://www.w3.org/2003/11/swrlb#greaterThanOrEqual";
  private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
  private final Model graph;
  private final Map<Resource, String> ids;
  private final Resource member, vip;
  private final Property monthly, creates, settles, paid, time;
  private final Model rule = ModelFactory.createDefaultModel();

  private record Receipt(String payment, String order, String date, String amount) {}

  private record Customer(String id, String total, boolean vip, List<Receipt> receipts) {}

  VipRule(CafeRules cafe) {
    graph = cafe.graph;
    ids = cafe.ids;
    member = cafe.entity("회원", OWL.Class);
    vip = cafe.entity("VIP고객", OWL.Class);
    if (!vip.hasProperty(RDFS.subClassOf, member))
      throw new IllegalArgumentException("VIP고객을 회원의 하위 유형으로 정의하세요.");
    var payment = cafe.entity("결제", OWL.Class);
    var order = cafe.entity("주문", OWL.Class);
    monthly = cafe.integerProperty("월구매액", member);
    creates = cafe.objectProperty("생성", member, order);
    settles = cafe.objectProperty("정산", payment, order);
    paid = cafe.integerProperty("결제금액", payment);
    time = graph.createProperty(cafe.entity("주문시각", OWL.DatatypeProperty).getURI());
    if (!time.hasProperty(RDFS.domain, order) || !time.hasProperty(RDFS.range, XSD.dateTime))
      throw new IllegalArgumentException("주문시각은 주문의 dateTime 속성이어야 합니다.");
    if (graph.contains(null, monthly) || graph.contains(null, RDF.type, vip))
      throw new IllegalArgumentException("월구매액과 VIP고객은 월별 계산 결과입니다. 원본의 수동 지정을 확인하세요.");
  }

  private static <T> T one(List<T> values, String field) {
    if (values.size() != 1) throw new IllegalArgumentException(field + " 항목이 정확히 하나여야 합니다.");
    return values.getFirst();
  }

  private Map<YearMonth, Map<Resource, List<Receipt>>> group() {
    var byMonth = new TreeMap<YearMonth, Map<Resource, List<Receipt>>>();
    // Start from payments. A join to order lines would count one payment many times.
    for (var payment :
        graph
            .listSubjectsWithProperty(RDF.type, paid.getPropertyResourceValue(RDFS.domain))
            .toList()) {
      var order = one(payment.listProperties(settles).toList(), "결제의 정산 대상").getResource();
      var owner = one(graph.listSubjectsWithProperty(creates, order).toList(), "주문 회원");
      var amount =
          new BigInteger(one(payment.listProperties(paid).toList(), "결제금액").getString().strip());
      var timestamp = one(order.listProperties(time).toList(), "주문시각").getString();
      var t =
          DateTimeFormatter.ISO_DATE_TIME.parseBest(
              timestamp, OffsetDateTime::from, LocalDateTime::from);
      var local =
          t instanceof OffsetDateTime od
              ? od.atZoneSameInstant(SEOUL)
              : ((LocalDateTime) t).atZone(SEOUL);
      byMonth
          .computeIfAbsent(YearMonth.from(local), k -> new HashMap<>())
          .computeIfAbsent(owner, k -> new ArrayList<>())
          .add(
              new Receipt(
                  ids.get(payment),
                  ids.get(order),
                  local.toLocalDate().toString(),
                  amount.toString()));
    }
    if (byMonth.isEmpty()) throw new IllegalArgumentException("집계할 결제가 없습니다.");
    return byMonth;
  }

  private Property sw(String local) {
    return rule.createProperty(S + local);
  }

  private Resource atom(String kind) {
    return rule.createResource().addProperty(RDF.type, rule.createResource(S + kind));
  }

  private Resource variable(String name) {
    return rule.createResource("urn:cafe:variable:" + name)
        .addProperty(RDF.type, rule.createResource(S + "Variable"));
  }

  private Resource typeAtom(Resource type, Resource subject) {
    return atom("ClassAtom")
        .addProperty(sw("classPredicate"), type)
        .addProperty(sw("argument1"), subject);
  }

  private Resource define() {
    rule.setNsPrefix("swrl", S);
    rule.setNsPrefix("swrlb", "http://www.w3.org/2003/11/swrlb#");
    for (var r : List.of(member, vip, monthly)) {
      for (var property : List.of(RDF.type, RDFS.label, RDFS.domain, RDFS.range, RDFS.subClassOf))
        rule.add(r.listProperties(property).toList());
    }
    var c = variable("c");
    var amount = variable("amount");
    var check =
        atom("BuiltinAtom")
            .addProperty(sw("builtin"), rule.createResource(GE))
            .addProperty(
                sw("arguments"),
                rule.createList(
                    new RDFNode[] {
                      amount, rule.createTypedLiteral("" + LIMIT, XSD.integer.getURI())
                    }));
    var value =
        atom("DatavaluedPropertyAtom")
            .addProperty(sw("propertyPredicate"), monthly)
            .addProperty(sw("argument1"), c)
            .addProperty(sw("argument2"), amount);
    // OWL API requires an anonymous swrl:Imp to preserve its body and head on reload.
    return rule.createResource()
        .addProperty(RDF.type, rule.createResource(S + "Imp"))
        .addProperty(RDFS.label, rule.createLiteral("월 구매액 기준 VIP고객 분류", "ko"))
        .addProperty(sw("body"), rule.createList(new RDFNode[] {typeAtom(member, c), value, check}))
        .addProperty(sw("head"), rule.createList(new RDFNode[] {typeAtom(vip, c)}));
  }

  // HermiT does not execute SWRL built-ins. Translate only the three atom kinds
  // emitted above, using the very same RDF list as the downloadable rule.
  private String term(RDFNode n) {
    if (n.isURIResource() && rule.contains(n.asResource(), RDF.type, rule.getResource(S + "Variable")))
      return "?" + n.asResource().getLocalName();
    return NodeFmtLib.strNT(n.asNode());
  }

  private String clause(Resource a) {
    if (a.hasProperty(RDF.type, rule.getResource(S + "BuiltinAtom"))) {
      if (!a.hasProperty(sw("builtin"), rule.getResource(GE)))
        throw new IllegalArgumentException("지원하지 않는 비교 연산");
      var args = a.getPropertyResourceValue(sw("arguments")).as(RDFList.class).asJavaList();
      return "ge(" + term(args.get(0)) + ", " + args.get(1).asLiteral().getInt() + ")";
    }
    var subject = term(a.getPropertyResourceValue(sw("argument1")));
    if (a.hasProperty(sw("classPredicate")))
      return "("
          + subject
          + " "
          + term(RDF.type)
          + " "
          + term(a.getPropertyResourceValue(sw("classPredicate")))
          + ")";
    return "("
        + subject
        + " "
        + term(a.getPropertyResourceValue(sw("propertyPredicate")))
        + " "
        + term(a.getPropertyResourceValue(sw("argument2")))
        + ")";
  }

  private String clauses(Resource implication, String side) {
    return String.join(
        " ",
        implication.getPropertyResourceValue(sw(side)).as(RDFList.class).asJavaList().stream()
            .map(n -> clause(n.asResource()))
            .toList());
  }

  Map<String, Object> evaluate() {
    var imp = define();
    var engine =
        new GenericRuleReasoner(
            List.of(
                Rule.parseRule(
                    "[vip: " + clauses(imp, "body") + " -> " + clauses(imp, "head") + "]")));
    engine.setMode(GenericRuleReasoner.FORWARD_RETE);
    var months = new ArrayList<Map<String, Object>>();
    for (var entry : group().entrySet()) {
      String month = entry.getKey().toString();
      var facts = ModelFactory.createDefaultModel();
      var result = ModelFactory.createDefaultModel();
      for (var m : List.of(facts, result)) {
        m.createResource("urn:cafe:month:" + month)
            .addProperty(RDF.type, OWL.Ontology)
            .addProperty(
                m.createProperty("http://purl.org/dc/terms/temporal"),
                m.createTypedLiteral(month, XSD.gYearMonth.getURI()));
      }
      for (var row : entry.getValue().entrySet()) {
        Resource c = row.getKey();
        var total =
            row.getValue().stream()
                .map(r -> new BigInteger(r.amount()))
                .reduce(BigInteger.ZERO, BigInteger::add);
        facts
            .add(c, RDF.type, member)
            .add(c.getProperty(RDFS.label))
            .add(c, monthly, facts.createTypedLiteral(total.toString(), XSD.integer.getURI()));
      }
      var inferred = ModelFactory.createInfModel(engine, facts);
      var customers = new ArrayList<Customer>();
      for (var row : entry.getValue().entrySet()) {
        var c = row.getKey();
        boolean classified = inferred.contains(c, RDF.type, vip);
        if (classified) result.add(c, RDF.type, vip);
        row.getValue().sort(Comparator.comparing(Receipt::date).thenComparing(Receipt::order));
        customers.add(
            new Customer(
                ids.get(c), facts.getProperty(c, monthly).getString(), classified, row.getValue()));
      }
      customers.sort(
          Comparator.comparing((Customer c) -> new BigInteger(c.total()))
              .reversed()
              .thenComparing(Customer::id));
      months.add(
          Map.of(
              "month",
              month,
              "customers",
              customers,
              "input",
              CafeRules.serialize(facts),
              "inferred",
              CafeRules.serialize(result)));
      inferred.close();
    }
    return Map.of(
        "months",
        months,
        "threshold",
        LIMIT,
        "swrl",
        CafeRules.serialize(rule),
        "rule",
        "회원(?c) ∧ 월구매액(?c, ?amount) ∧ swrlb:greaterThanOrEqual(?amount, "
            + LIMIT
            + ") → VIP고객(?c)");
  }
}
