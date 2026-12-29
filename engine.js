import { Store as Graph, DataFactory, Parser, Writer } from "n3";
import { Store, initSync, defaultGraph } from "oxigraph/web.js";
import wasm from "oxigraph/web_bg.wasm";
const { namedNode: n, quad } = DataFactory;
const r = "http://www.w3.org/2000/01/rdf-schema#",
  o = "http://www.w3.org/2002/07/owl#",
  T = n("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
  sub = n(r + "subClassOf"),
  prop = n(r + "subPropertyOf"),
  inv = n(o + "inverseOf");
const print = (q) => new Writer({ format: "N-Triples" }).quadsToString(q);
function closure(text) {
  const g = new Graph(new Parser({ format: "N-Triples" }).parse(text)),
    todo = g.getQuads(null, null, null, null),
    initial = todo.length,
    rows = [],
    issues = [];
  function add(a, p, b, rule) {
    if (
      a.termType !== "NamedNode" ||
      p.termType !== "NamedNode" ||
      b.termType === "BlankNode"
    )
      return;
    const t = quad(a, p, b);
    if (g.has(t)) return;
    if (rows.length >= 25000)
      throw Error("추론 결과 25,000건 초과. 더 작은 모델로 실행하세요.");
    g.addQuad(t);
    todo.push(t);
    rows.push([a.value, p.value, b.value, rule]);
  }
  for (let i = 0; i < todo.length; i++) {
    const { subject: a, predicate: p, object: b } = todo[i];
    if (a.termType !== "NamedNode" || b.termType === "BlankNode") continue;
    if (
      p.value === o + "equivalentClass" ||
      p.value === o + "equivalentProperty"
    ) {
      let k = p.value === o + "equivalentClass" ? sub : prop;
      add(a, k, b, "동등 관계");
      add(b, k, a, "동등 관계");
    }
    if (p.equals(sub) || p.equals(prop)) {
      for (let z of g.getObjects(b, p, null))
        if (!z.equals(a)) add(a, p, z, "계층 이행");
      for (let z of g.getSubjects(p, a, null))
        if (!z.equals(b)) add(z, p, b, "계층 이행");
      if (p.equals(sub))
        for (let z of g.getSubjects(T, a, null)) add(z, T, b, "상위 클래스");
      else
        for (let t of g.getQuads(null, a, null, null))
          add(t.subject, b, t.object, "상위 속성");
    }
    if (p.equals(T))
      for (let z of g.getObjects(b, sub, null)) add(a, T, z, "상위 클래스");
    if (p.equals(inv)) add(b, p, a, "역속성 대칭");
    for (let z of g.getObjects(p, inv, null)) add(b, z, a, "역속성");
    for (let z of g.getSubjects(inv, p, null)) add(b, z, a, "역속성");
    for (let z of g.getObjects(p, prop, null)) add(a, z, b, "상위 속성");
    for (let z of g.getObjects(p, n(r + "domain"), null))
      add(a, T, z, "도메인");
    for (let z of g.getObjects(p, n(r + "range"), null)) add(b, T, z, "범위");
  }
  for (const t of g.getQuads(null, n(o + "disjointWith"), null, null)) {
    for (const a of g.getSubjects(T, t.subject, null))
      if (g.countQuads(a, T, t.object, null))
        issues.push([a.value, t.subject.value, t.object.value]);
  }
  return { rows, issues, extra: print(todo.slice(initial)) };
}
self.onmessage = ({ data: { text, mode, query, include, base } }) => {
  try {
    if (mode === "infer") {
      postMessage(closure(text));
      return;
    }
    initSync({ module: wasm });
    let store = new Store();
    if (mode === "xml") {
      store.load(text, { format: "application/rdf+xml" });
      postMessage({
        text: store.dump({
          format: "application/n-triples",
          from_graph_name: defaultGraph(),
        }),
      });
      return;
    }
    store.load(text + (include ? "\n" + closure(text).extra : ""), {
      format: "application/n-triples",
    });
    if (mode === "exportXML") {
      postMessage({
        text: store.dump({
          format: "application/rdf+xml",
          from_graph_name: defaultGraph(),
        }),
      });
      return;
    }
    let result = store.query(query, { base_iri: base });
    if (typeof result === "boolean") {
      postMessage({ columns: ["ASK"], rows: [[String(result)]] });
      return;
    }
    let table = result[0] instanceof Map,
      columns = table
        ? [...new Set(result.flatMap((row) => [...row.keys()]))]
        : ["subject", "predicate", "object"];
    let rows = result
      .slice(0, 1000)
      .map((row) =>
        columns.map((k) => (table ? row.get(k) : row[k])?.toString() || ""),
      );
    postMessage({ columns, rows, count: result.length });
  } catch (e) {
    postMessage({ error: String(e.message || e) });
  }
};
