import { Store, DataFactory as rdf } from "n3";
const { namedNode: n, quad, literal } = rdf;
const owl = "http://www.w3.org/2002/07/owl#",
  r = "http://www.w3.org/2000/01/rdf-schema#",
  type = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
  xsd = "http://www.w3.org/2001/XMLSchema#";
export const source = "urn:onto-studio:sourceEvidence";
export const kinds = {
  class: "클래스",
  subclass: "상속",
  relation: "객체 속성",
  data: "데이터 속성",
};
export const datatypes = [
  "string",
  "integer",
  "decimal",
  "boolean",
  "date",
  "dateTime",
  "double",
];
const clean = (s) =>
  String(s ?? "")
    .trim()
    .normalize("NFC")
    .replace(/\s+/g, " ");
function datatype(s) {
  const v = clean(s).toLowerCase().replace(/^xsd:/, "").split("(")[0];
  return (
    datatypes.find((t) => t.toLowerCase() === v) ||
    {
      varchar: "string",
      nvarchar: "string",
      varchar2: "string",
      text: "string",
      char: "string",
      문자열: "string",
      int: "integer",
      bigint: "integer",
      정수: "integer",
      numeric: "decimal",
      number: "decimal",
      실수: "decimal",
      timestamp: "dateTime",
      날짜: "date",
      bool: "boolean",
    }[v] ||
    ""
  );
}
export function csv(text, sep = ",") {
  let a = [],
    row = [],
    s = "",
    quote = false,
    line = 1,
    start = 1;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? "\n";
    if (ch === '"') {
      if (quote && text[i + 1] === '"') {
        s += '"';
        i++;
      } else quote = !quote;
    } else if (!quote && (ch === sep || ch === "\n")) {
      row.push(s.trim());
      s = "";
      if (row.length > 256) throw Error("CSV 열 한도 초과");
      if (ch === "\n") {
        if (row.some(Boolean)) a.push([start + "행", row]);
        row = [];
        start = line + 1;
      }
    } else s += ch;
    if (ch === "\n") line++;
  }
  if (quote) throw Error("닫히지 않은 CSV 따옴표가 있습니다.");
  return a;
}
export function combine(rows) {
  const unique = new Map();
  for (const row of rows) {
    const key = JSON.stringify([
      row.kind,
      row.subject,
      row.name,
      row.object,
      row.description,
    ]);
    if (!unique.has(key)) unique.set(key, { ...row, evidence: [] });
    const v = unique.get(key);
    v.evidence.push(...row.evidence);
    v.selected ||= row.selected;
  }
  if (unique.size > 500)
    throw Error("후보 500개 초과 · 작은 문서로 나눠 주세요.");
  return [...unique.values()];
}
const negative =
  /않|금지|불가|아니|제외|없다|말아야|못한다|하지 말|(?:^|\s)(?:안|못)\s|해선 안|해서는 안|불허/;
const sentences = (line) =>
  line
    .split(/(?<!\d)\.|\.(?!\d)|[!?。]|\n/)
    .map(clean)
    .filter(Boolean);
export function extract(records, ai = [], aiOnly = false) {
  const contact =
    /(?:담당자|전화번호|휴대폰|연락처|이메일|전자우편|e-mail|email)\s*[:：]|[\w.+-]+@[\w.-]+\.\w+|0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}/i;
  const original = records;
  records = records.map((v) =>
    contact.test(v.cells.join(" ")) ? { ...v, cells: [""] } : v,
  );
  const snippets = records.map((v) => (v.cells.length === 1 ? v.cells[0] : ""));
  const descriptions = new Map(),
    anchors = new Map();
  let fragment = "";
  const facts = [],
    missed = [];
  let headers = null,
    context = "",
    used = new Set();
  function add(
    i,
    kind,
    name = "",
    subject = "",
    object = "",
    description = "",
    origin = "규칙",
  ) {
    const rec = records[i];
    if (!rec || !Object.hasOwn(kinds, kind)) return;
    let line = fragment || snippets[i];
    if ([name, subject, object, description].some((v) => typeof v !== "string"))
      return;
    name = kind === "subclass" ? "" : clean(name);
    subject = kind === "class" ? "" : clean(subject);
    object =
      kind === "class"
        ? ""
        : kind === "data"
          ? datatype(object)
          : clean(object);
    const terms =
      kind === "class"
        ? [name]
        : kind === "subclass"
          ? [subject, object]
          : [subject, name, object];
    if (terms.some((v) => !v || v.length > 96) || description.length > 1500)
      return;
    const key = JSON.stringify([i, kind, name, subject, object]);
    if (aiOnly && origin !== "AI") {
      if (origin === "표" || kind !== "class")
        anchors.set(JSON.stringify([i, clean(line)]), {
          kind,
          subject,
          name,
          object,
          origin,
        });
      if (description) descriptions.set(key, description);
      return;
    }
    if (origin === "AI") {
      description = descriptions.get(key) || "";
      const table =
        anchors.get(JSON.stringify([i, clean(snippets[i])]))?.origin === "표";
      line = (table ? [snippets[i]] : sentences(snippets[i])).find(
        (s) =>
          !negative.test(s) &&
          [subject, kind === "data" ? "" : object, name]
            .filter(Boolean)
            .every((v) => s.includes(v)),
      );
      const explicit = anchors.get(JSON.stringify([i, clean(line)]));
      if (explicit && (table || kind !== "class")) {
        const property =
          kind === "relation" && !table ? object + " " + name : name;
        if (
          kind !== explicit.kind ||
          subject !== explicit.subject ||
          object !== explicit.object ||
          property !== explicit.name
        )
          return;
      }
      if (
        kind === "data" &&
        !explicit &&
        !line
          ?.split(/[^가-힣a-zA-Z0-9:]+/)
          .some((t) => datatype(t.replace(/(이다|입니다)$/, "")) === object)
      )
        return;
      if (
        !line ||
        (kind === "subclass" &&
          !/(하위|일종|세부 유형|종류|상속|subclass)/i.test(line))
      )
        return;
    }
    facts.push({
      kind,
      name,
      subject,
      object,
      description: clean(description),
      selected: false,
      evidence: [{ file: rec.file, location: rec.location, line, origin }],
    });
    used.add(i);
  }
  records.forEach(({ cells, file, location }, i) => {
    fragment = "";
    const section =
      file + "|" + location.split(" · ")[0].replace(/^\d+행$/, "");
    if (context !== section) {
      headers = null;
      context = section;
    }
    if (cells.length > 1) {
      const h = cells.map((s) => clean(s).replace(/\s/g, "").toLowerCase());
      const idx = (...keys) => h.findIndex((s) => keys.includes(s));
      const content = idx(
        "요구사항내용",
        "요구사항",
        "업무규칙",
        "본문",
        "요구사항설명",
      );
      if (content >= 0) {
        headers = { content };
        used.add(i);
        return;
      }
      if (headers?.content != null) {
        cells = [cells[headers.content] || ""];
        snippets[i] = cells[0];
      } else {
        const d = {
          k: idx("유형", "kind", "구분"),
          a: idx(
            "시작",
            "주어",
            "도메인",
            "domain",
            "테이블명",
            "테이블",
            "엔티티명",
            "엔티티",
            "클래스명",
          ),
          b: idx(
            "대상",
            "목적어",
            "range",
            "상위클래스",
            "데이터타입",
            "자료형",
            "타입",
          ),
          name: idx(
            "이름",
            "용어",
            "용어명",
            "표준용어명",
            "컬럼명",
            "컬럼",
            "속성명",
            "명칭",
            "관계명",
            "name",
          ),
          desc: idx("설명", "정의", "용어정의", "비고", "description"),
        };
        if (
          d.name >= 0 &&
          (d.k >= 0 || d.desc >= 0 || (d.a >= 0 && d.b >= 0))
        ) {
          d.mode =
            d.k >= 0
              ? ""
              : d.a >= 0 && d.b >= 0
                ? h.includes("관계명")
                  ? "relation"
                  : "data"
                : "class";
          d.fields = [d.k, d.name, d.a, d.b, d.desc]
            .filter((n) => n >= 0)
            .sort((a, b) => a - b);
          d.scope =
            d.mode === "data" &&
            ["테이블명", "테이블", "엔티티", "엔티티명"].includes(h[d.a]);
          d.labels = cells;
          headers = d;
          used.add(i);
          return;
        }
        if (headers) {
          const { k, a, b, name, desc, mode } = headers,
            kind =
              mode ||
              {
                클래스: "class",
                개념: "class",
                상속: "subclass",
                관계: "relation",
                객체속성: "relation",
                속성: "data",
                데이터속성: "data",
              }[clean(cells[k]).replace(/\s/g, "")] ||
              cells[k];
          snippets[i] = headers.fields
            .map(
              (j) => (aiOnly ? headers.labels[j] + "=" : "") + (cells[j] || ""),
            )
            .join(" | ");
          add(
            i,
            kind,
            !aiOnly && headers.scope && cells[name]
              ? cells[a] + "." + cells[name]
              : cells[name],
            cells[a],
            cells[b],
            cells[desc],
            "표",
          );
          return;
        }
      }
    }
    if (cells.length > 1) return;
    for (let line of sentences(cells[0])) {
      fragment = line;
      line = clean(line).replace(/^(?:[-•]|\[?REQ[-_ ]?\d+\]?[:.\s]*)\s*/i, "");
      if (line.length > 300 || negative.test(line)) continue;
      let m = line.match(
        /^(.{1,45}?)(?:은|는|이|가) (.{1,45}?)(?:의 (?:하위 (?:개념|유형|클래스)|일종)|에 속하는 하위 개념)(?:이다|입니다)$/,
      );
      if (m) {
        add(i, "subclass", "", m[1], m[2]);
        continue;
      }
      m = line.match(
        /^(.{1,45}?)(?:은|는|이|가) (?:(?:(?:하나|한 개|\d+개) 이상의?|최소 \d+개의?) )?(.{1,45}?)(?:을|를) (생성|포함|작성|관리|요청|등록|소유|처리|발급|구매|승인|조회|보유|사용|담당|참조|지정|정산)(?:한다|합니다|할 수 있다|해야 한다|하여야 한다)$/,
      );
      if (m) {
        add(i, "relation", m[2] + " " + m[3], m[1], m[2]);
        continue;
      }
      m = line.match(
        /^(.{1,45}?)의 (.{1,45}?)(?:은|는|이|가) ([\w가-힣]+?)(?:이다|입니다)$/,
      );
      if (m) {
        add(i, "data", m[2], m[1], m[3]);
        continue;
      }
      m = line.match(/^([가-힣A-Za-z][가-힣\w ]{0,40})\s*[:：]\s*(.{2,300})$/);
      if (m) add(i, "class", m[1], "", "", m[2]);
    }
  });
  fragment = "";
  for (const v of ai)
    if (v && Number.isInteger(v.row) && v.row >= 0)
      add(v.row, v.kind, v.name, v.subject, v.object, "", "AI");
  records.forEach((v, i) => {
    if (!used.has(i)) missed.push(original[i]);
  });
  return { facts: combine(facts), missed, snippets };
}

export function generate(rows, original, base, trace = false) {
  const g = new Store(original);
  const existing = new Store(original),
    impact = new Set();
  const errors = [],
    changes = [];
  const add = (a, p, b) => {
    const t = quad(n(a), n(p), typeof b === "string" ? n(b) : b);
    if (!g.has(t)) {
      g.addQuad(t);
      changes.push(t);
    }
  };
  const refs = new Map();
  const label = (a, label) => add(a, r + "label", literal(label, "ko"));
  for (const t of original)
    if (t.predicate.value === r + "label") {
      const key = clean(t.object.value);
      if (!refs.has(key)) refs.set(key, new Set());
      refs.get(key).add(t.subject.value);
    }
  function entity(name, kind) {
    name = clean(name);
    if (!name || name.length > 96 || /[\u0000-\u001f]/.test(name))
      throw Error("이름을 1~96자로 입력하세요.");
    const candidates = [...(refs.get(name) || [])].filter((a) =>
      g.countQuads(n(a), n(type), n(owl + kind), null),
    );
    if (candidates.length > 1)
      throw Error(name + " · 같은 이름의 항목이 여러 개입니다.");
    if (candidates.length) return candidates[0];
    const uri = base + kind + "_" + encodeURIComponent(name);
    if (
      g.countQuads(n(uri), null, null, null) ||
      g.countQuads(null, n(uri), null, null) ||
      g.countQuads(null, null, n(uri), null)
    )
      throw Error(name + " · IRI가 이미 사용 중입니다.");
    add(uri, type, owl + kind);
    label(uri, name);
    if (!refs.has(name)) refs.set(name, new Set());
    refs.get(name).add(uri);
    return uri;
  }
  const cls = (v) => entity(v, "Class");
  const created = new Set(),
    linked = new Set();
  for (const [index, row] of rows.entries()) {
    if (!row.selected) continue;
    try {
      const { subject, name, object, kind, description } = row;
      let id;
      if (kind === "class") {
        id = cls(name);
        created.add(clean(name));
      } else {
        const a = cls(subject);
        linked.add(clean(subject));
        if (kind === "subclass") {
          id = a;
          const b = cls(object);
          linked.add(clean(object));
          const stack = [b],
            seen = new Set();
          while (stack.length) {
            const next = stack.pop();
            if (next === a) throw Error("순환 상속입니다.");
            if (!seen.has(next)) {
              seen.add(next);
              stack.push(
                ...g
                  .getObjects(n(next), n(r + "subClassOf"), null)
                  .filter((t) => t.termType === "NamedNode")
                  .map((t) => t.value),
              );
            }
          }
          add(a, r + "subClassOf", b);
        } else {
          if (kind === "data" && !datatypes.includes(object))
            throw Error("자료형을 확인하세요.");
          const b =
            kind === "data"
              ? xsd + (object === "date" ? "string" : object)
              : cls(object);
          if (kind !== "data") linked.add(clean(object));
          id = entity(
            name,
            kind === "relation" ? "ObjectProperty" : "DatatypeProperty",
          );
          for (const [p, v] of [
            ["domain", a],
            ["range", b],
          ]) {
            if (
              g
                .getObjects(n(id), n(r + p), null)
                .some((term) => term.value !== v)
            )
              throw Error(
                name +
                  " · 기존 정의역 또는 범위와 다릅니다. 속성 이름을 구분하세요.",
              );
            if (
              existing.countQuads(n(id), n(type), null, null) &&
              !existing.countQuads(n(id), n(r + p), null, null)
            )
              impact.add(id);
            add(id, r + p, v);
          }
        }
      }
      if (kind === "data" && object === "date")
        add(
          id,
          r + "comment",
          literal(
            "원본 자료형 date · OWL 2 DL 호환을 위해 날짜만 있는 값은 xsd:string으로 저장합니다.",
            "ko",
          ),
        );
      if (description && kind !== "subclass")
        add(id, r + "comment", literal(description, "ko"));
      {
        if (
          g
            .getObjects(n(source), n(type), null)
            .some((v) => v.value !== owl + "AnnotationProperty")
        )
          throw Error("산출물 근거 IRI 충돌");

        add(source, type, owl + "AnnotationProperty");
        label(source, "산출물 근거");
        for (const e of row.evidence)
          add(
            id,
            source,
            literal(
              [
                e.file,
                e.location,
                e.origin,
                [kinds[kind], subject, name, object]
                  .filter(Boolean)
                  .join(" → "),
                ...(trace ? ["원문 " + e.line] : []),
              ].join(" · "),
            ),
          );
      }
    } catch (e) {
      errors.push(index + 1 + "행 · " + e.message);
    }
  }
  return {
    changes,
    impact: [...impact],
    errors,
    linked: [...linked].filter((a) => !created.has(a)),
    q: g.getQuads(null, null, null, null),
  };
}
