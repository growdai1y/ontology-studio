import { DataFactory as rdf, Store } from "n3";
import sample from "./examples/practice/cafe-kg.json";
import { source } from "./extract.mjs";
const { namedNode: n, literal } = rdf;
const rdfType = n("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
  rdfs = "http://www.w3.org/2000/01/rdf-schema#",
  owl = "http://www.w3.org/2002/07/owl#",
  xsd = "http://www.w3.org/2001/XMLSchema#";
export function practiceData(facts) {
  return sample.nodes.every((v) =>
    facts.some((f) => f.kind === "class" && f.name === v.type),
  ) &&
    [...sample.edges, ...sample.values].every((v) =>
      facts.some((f) => f.name === v.property),
    )
    ? sample
    : null;
}
export function citations(kg, texts) {
  if (!kg?.nodes?.length) return;
  const nodes = new Map(kg.nodes.map((v) => [v.id, v.label]));
  const cite = (v, terms) => {
    if (
      !texts[v.row]
        ?.split(/(?<!\d)\.|\.(?!\d)|[!?。\n]/)
        .some(
          (s) =>
            !/(금지|제외|불가|없다|않|못한다|\bnot\b|\bnever\b)/i.test(s) &&
            terms.every((t) => t && s.includes(t)),
        )
    )
      throw Error("지식 그래프의 원문 근거를 확인할 수 없습니다.");
  };
  kg.nodes.forEach((v) => cite(v, [v.label]));
  kg.edges.forEach((v) =>
    cite(v, [nodes.get(v.source), v.property, nodes.get(v.target)]),
  );
  kg.values.forEach((v) => cite(v, [nodes.get(v.source), v.value]));
  return kg;
}
export function withKG(result, kg, base, original, sources) {
  if (!kg || result.errors.length) return result;
  const graph = new Store(result.q);
  const get = (kind, label) => {
    const found = graph
      .getSubjects(n(rdfs + "label"), literal(label, "ko"), null)
      .find((a) => graph.countQuads(a, rdfType, n(owl + kind), null));
    if (!found)
      throw Error("KG를 함께 저장하려면 ‘" + label + "’도 모델에 포함하세요.");
    return found;
  };
  const nodes = new Map();
  const add = (s, p, o) => {
    if (graph.countQuads(s, p, o, null)) throw Error("중복된 항목입니다.");
    graph.addQuad(s, p, o);
  };
  const bind = (id, property, role) => {
    const item = nodes.get(id);
    const expected = graph.getObjects(property, n(rdfs + role), null)[0];
    const stack = [item.type],
      seen = new Set();
    while (stack.length) {
      const v = stack.pop();
      if (expected.equals(v)) return item.uri;
      if (!seen.has(v.value)) {
        seen.add(v.value);
        stack.push(...graph.getObjects(v, n(rdfs + "subClassOf"), null));
      }
    }
    throw Error(item.label + "의 유형과 연결이 맞지 않습니다.");
  };
  function trace(s, v, old) {
    const r = sources?.[v.row];
    graph.addQuad(
      s,
      n(source),
      literal(
        (r
          ? r.file + " · " + r.location + " · AI"
          : "연습용 가상 데이터 · 가상주문.txt · " + v.row + "행") +
          (JSON.stringify(v) === JSON.stringify(old) ? "" : " · 사용자 수정"),
      ),
    );
  }
  try {
    kg.nodes.forEach((v, i) => {
      if (!v.label.trim() || !v.id || nodes.has(v.id))
        throw Error("개체 이름과 ID를 확인하세요.");
      const uri = n(base + "Individual_" + encodeURIComponent(v.id)),
        type = get("Class", v.type);
      nodes.set(v.id, { uri, type, label: v.label });
      add(uri, rdfType, n(owl + "NamedIndividual"));
      add(uri, rdfType, type);
      add(uri, n(rdfs + "label"), literal(v.label, "ko"));
      trace(uri, v, original.nodes[i]);
    });
    kg.edges.forEach((e, i) => {
      const property = get("ObjectProperty", e.property),
        s = bind(e.source, property, "domain");
      add(s, property, bind(e.target, property, "range"));
      trace(s, e, original.edges[i]);
    });
    kg.values.forEach((v, i) => {
      const p = get("DatatypeProperty", v.property),
        s = bind(v.source, p, "domain"),
        dt = graph.getObjects(p, n(rdfs + "range"), null)[0];
      const kind = dt.value.slice(xsd.length);
      if (
        !v.value.trim() ||
        (kind === "integer" && !/^[+-]?\d+$/.test(v.value)) ||
        (kind === "boolean" && !/^(true|false|0|1)$/.test(v.value)) ||
        (["decimal", "double"].includes(kind) &&
          !Number.isFinite(Number(v.value))) ||
        (kind === "dateTime" &&
          (!v.value.includes("T") || isNaN(Date.parse(v.value))))
      )
        throw Error(v.property + "의 값은 " + kind + " 형식이어야 합니다.");
      add(s, p, literal(v.value, dt));
      trace(s, v, original.values[i]);
    });
    return { ...result, q: graph.getQuads(null, null, null, null) };
  } catch (e) {
    return { ...result, errors: [e.message] };
  }
}
