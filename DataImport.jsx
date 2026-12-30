import React, { useMemo, useRef, useState } from "react";
import {
  Database,
  FolderOpen,
  Files,
  Upload,
  Download,
  X,
  ArrowRight,
} from "lucide-react";
import { Parser, Store } from "n3";
import { picked, dropped } from "./intakeFiles.js";

const formats = ".csv,.tsv,.xlsx,.ttl,.json,.jsonl,.ndjson,.json.gz,.gz";
const norm = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s._-]/g, "");
const equal = (a, b) => norm(a) === norm(b);
const one = (items) => (items.length === 1 ? items[0] : undefined);
const ext = (name) => name.split(".").pop().toLowerCase();
const fail = (message) => {
  throw Error(message);
};

// Preserve large numeric identifiers in browsers supporting JSON.parse source text.
function json(text) {
  return JSON.parse(text, (_, v, ctx) => {
    if (typeof v !== "number") return v;
    if (ctx?.source) return ctx.source;
    if (
      !Number.isFinite(v) ||
      (Number.isInteger(v) && !Number.isSafeInteger(v))
    )
      fail("정밀도가 중요한 숫자는 JSON 문자열로 입력하세요.");
    return String(v);
  });
}
const isObject = (o) => o && typeof o === "object" && !Array.isArray(o);

function jsonTable(name, records, lines) {
  const keys = new Set();
  const rows = records.map((record, i) => {
    const row = lines?.[i] ?? i + 1;
    if (!isObject(record))
      fail(name + " · " + row + "행에 JSON 객체가 필요합니다.");
    const values = Object.create(null);
    function flatten(obj, prefix) {
      for (const [key, value] of Object.entries(obj)) {
        const label = prefix + key;
        if (!key.trim() || Object.hasOwn(values, label))
          fail(name + " · 비어 있거나 중복된 열 이름을 확인하세요. " + label);
        if (Array.isArray(value))
          fail(
            name +
              " · " +
              row +
              "행 " +
              label +
              " 배열은 키가 있는 별도 표로 분리하세요.",
          );
        if (isObject(value)) flatten(value, label + ".");
        else {
          keys.add(label);
          values[label] = String(value ?? "").trim();
        }
      }
    }
    flatten(record, "");
    return { row, values };
  });
  if (!rows.length || !keys.size) fail(name + " · 데이터 행이 없습니다.");
  return { name, columns: [...keys], rows };
}

async function readTables(file, name) {
  const kind = ext(name);
  if (kind === "gz") return { direct: file };
  if (["json", "jsonl", "ndjson"].includes(kind)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    if (kind !== "json") {
      const records = [],
        lines = [];
      text.split(/\r?\n/).forEach((line, i) => {
        if (!line.trim()) return;
        try {
          records.push(json(line));
        } catch (error) {
          fail(i + 1 + "행 · " + error.message);
        }
        lines.push(i + 1);
      });
      return [jsonTable(name, records, lines)];
    }
    const data = json(text);
    if (Array.isArray(data)) return [jsonTable(name, data)];
    if (!isObject(data)) fail("JSON 객체 또는 객체 배열을 입력하세요.");
    if (["nodes", "edges", "values"].every((k) => Array.isArray(data[k])))
      return { direct: file };
    const entries = Object.entries(data);
    if (entries.length && entries.every(([, v]) => Array.isArray(v)))
      return entries.map(([key, rows]) => jsonTable(name + " · " + key, rows));
    return [jsonTable(name, [data])];
  }
  const res = await fetch("/api/files/" + kind, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  const data = await res.json();
  if (!res.ok) fail(data.error || "표를 읽지 못했습니다.");
  const sheets = new Map();
  for (const [location, cells] of data.records) {
    const sheet = kind === "xlsx" ? location.replace(/ · \d+행$/, "") : "";
    const row = Number(location.match(/(\d+)행$/)?.[1]);
    if (!sheets.has(sheet)) sheets.set(sheet, []);
    sheets.get(sheet).push({ row, cells });
  }
  return [...sheets].map(([sheet, [header, ...body]]) => {
    const source = sheet ? name + " · " + sheet : name;
    const columns = header.cells.map((s) => s.trim());
    if (columns.some((c) => !c) || new Set(columns).size !== columns.length)
      fail(source + " · 첫 행에 서로 다른 열 이름을 입력하세요.");
    if (!body.length) fail(source + " · 머리글 아래에 데이터가 없습니다.");
    const rows = body.map(({ row, cells }) => {
      if (cells.length > columns.length)
        fail(source + " · " + row + "행에 머리글보다 많은 열이 있습니다.");
      return {
        row,
        values: Object.fromEntries(
          columns.map((c, i) => [c, (cells[i] ?? "").trim()]),
        ),
      };
    });
    return { name: source, columns, rows };
  });
}

function schemaFor(facts) {
  const types = new Set(),
    parents = new Map(),
    props = [];
  for (const { kind, name, subject, object } of facts) {
    if (kind === "class") types.add(name);
    else {
      types.add(subject);
      if (kind !== "data") types.add(object);
      if (kind === "subclass") {
        if (!parents.has(subject)) parents.set(subject, []);
        parents.get(subject).push(object);
      } else props.push({ kind, name, subject, object });
    }
  }
  function matches(type, base) {
    const family = new Set([type]);
    for (const t of family) for (const p of parents.get(t) || []) family.add(p);
    return family.has(base);
  }
  return { types: [...types].filter(Boolean), props, matches };
}

function choices(t, tables, schema) {
  const result = [];
  for (const p of schema.props) {
    if (p.kind === "data") {
      if (schema.matches(t.type, p.subject))
        result.push({ name: p.name, datatype: p.object });
      continue;
    }
    if (p.kind !== "relation") continue;
    for (const inverse of [false, true]) {
      if (!schema.matches(t.type, inverse ? p.object : p.subject)) continue;
      for (const target of tables) {
        if (schema.matches(target.type, inverse ? p.subject : p.object))
          result.push({ name: p.name, target: target.name, inverse });
      }
    }
  }
  return result;
}

const keyStem = (c) => norm(c).replace(/(id|key|번호|코드|식별자)$/, "");
function initial(table, schema) {
  const stem = table.name
    .split(" · ")
    .at(-1)
    .split("/")
    .at(-1)
    .replace(/\.[^.]+$/, "");
  const match =
    one(schema.types.filter((t) => equal(t, stem) || equal(t + "s", stem))) ||
    one(
      schema.types.filter((t) =>
        table.columns.some(
          (c) => keyStem(c) === norm(t) && norm(c) !== norm(t),
        ),
      ),
    ) ||
    one(schema.types);
  return { ...table, type: match || "", mapping: {} };
}
function defaults(table) {
  const { type, columns } = table;
  const byName = (names) =>
    names.map((n) => columns.find((c) => equal(c, n))).find(Boolean);
  const key =
    byName([
      "id",
      type + "id",
      type + "번호",
      type + "코드",
      "식별자",
      "번호",
      "코드",
      "key",
    ]) || "";
  const label =
    byName([
      type + "명",
      type + "이름",
      "이름",
      "명칭",
      "name",
      "label",
      "title",
      "표시명",
    ]) || "";
  return { ...table, key, label, mapping: {} };
}
function suggest(t, tables, schema) {
  const options = choices(t, tables, schema);
  const mapping = Object.create(null);
  for (const col of t.columns) {
    const direct = one(
      options.filter(
        (p) => equal(p.name, col) || equal(p.name, t.type + "." + col),
      ),
    );
    const link =
      col !== t.key &&
      one(
        options.filter((p) => {
          if (!p.target) return false;
          const target = tables.find((other) => other.name === p.target);
          return (
            !!keyStem(col) &&
            (keyStem(col) === norm(p.name) ||
              (keyStem(col) === norm(target.type) &&
                (norm(col) !== norm(target.type) || col === target.key)))
          );
        }),
      );
    if (direct || link) mapping[col] = direct || link;
  }
  return { ...t, mapping };
}
function cell(v, where, max = 150) {
  if (!v) fail(where + " 값이 비어 있습니다.");
  if (v.length > max || /[\u0000-\u001f\u007f-\u009f]/.test(v))
    fail(where + " 길이 또는 제어 문자를 확인하세요.");
  return v;
}
function literal(value, datatype, where) {
  const patterns = {
    integer: /^[+-]?\d+$/,
    decimal: /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/,
    double: /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|NaN|-?INF)$/i,
    boolean: /^(?:true|false|1|0)$/,
  };
  if (patterns[datatype] && !patterns[datatype].test(value))
    fail(where + " · " + datatype + " 형식이 아닙니다. " + value);
  return cell(value, where, 1500);
}

// Resolve all primary keys before reading any foreign keys. Input order is irrelevant.
function convert(tables, schema) {
  const nodes = [],
    edges = [],
    values = [],
    ids = new Map(),
    used = new Set();
  for (const t of tables) {
    if (!schema.types.includes(t.type))
      fail(t.name + " · 개체 유형을 선택하세요.");
    if (!t.columns.includes(t.key)) fail(t.name + " · 기본 키를 선택하세요.");
    if (t.label && !t.columns.includes(t.label))
      fail(t.name + " · 이름 열을 확인하세요.");
    const index = new Map();
    ids.set(t.name, index);
    for (const { row, values: v } of t.rows) {
      const where = t.name + " · " + row + "행 ";
      const key = cell(v[t.key], where + t.key);
      const id = cell(t.type + ":" + key, where + "개체 ID");
      if (used.has(id)) fail(where + "· 중복된 개체 ID " + id);
      used.add(id);
      index.set(key, id);
      nodes.push({
        id,
        type: t.type,
        label: cell(v[t.label] || key, where + "이름"),
        row,
      });
    }
  }
  for (const t of tables) {
    const options = choices(t, tables, schema);
    const bindings = Object.entries(t.mapping);
    for (const [column, rule] of bindings) {
      if (
        !t.columns.includes(column) ||
        !options.some((p) => JSON.stringify(p) === JSON.stringify(rule))
      )
        fail(t.name + " · " + column + " 연결을 다시 선택하세요.");
    }
    for (const { row, values: v } of t.rows) {
      const id = ids.get(t.name).get(v[t.key]);
      for (const [column, rule] of bindings) {
        const value = v[column];
        if (!value) continue;
        const where = t.name + " · " + row + "행 · " + column;
        if (rule.target) {
          const ref = ids.get(rule.target).get(value);
          if (!ref)
            fail(
              where +
                " · " +
                rule.target +
                "에서 키 ‘" +
                value +
                "’을 찾지 못했습니다.",
            );
          const source = rule.inverse ? ref : id,
            target = rule.inverse ? id : ref;
          const key = JSON.stringify([source, rule.name, target]);
          if (used.has(key)) fail(where + " · 중복된 관계입니다.");
          used.add(key);
          edges.push({ source, property: rule.name, target, row });
        } else {
          const checked = literal(value, rule.datatype, where);
          const key = JSON.stringify([id, rule.name, checked]);
          if (used.has(key)) fail(where + " · 중복된 속성값입니다.");
          used.add(key);
          values.push({ source: id, property: rule.name, value: checked, row });
        }
      }
    }
  }
  return { nodes, edges, values };
}

// Accept instance data only. A schema embedded in the source may not replace
// the selected model or introduce properties through matching display labels.
function turtleGraph(source, ttl, schema) {
  if (!ttl) fail("현재 온톨로지를 먼저 확인하세요.");
  const type = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
  const owl = "http://www.w3.org/2002/07/owl#";
  const rdfs = "http://www.w3.org/2000/01/rdf-schema#";
  const read = (text) =>
    new Store(new Parser({ format: "Turtle" }).parse(text));
  const ontology = read(ttl),
    graph = read(source);
  const classes = new Map(),
    props = new Map(),
    bases = new Set();
  const labels = (store, subject) =>
    store
      .getObjects(subject, rdfs + "label", null)
      .filter((o) => o.termType === "Literal");
  for (const kind of ["Class", "ObjectProperty", "DatatypeProperty"]) {
    for (const subject of ontology.getSubjects(type, owl + kind, null)) {
      if (subject.termType !== "NamedNode") continue;
      for (const { value: name } of labels(ontology, subject)) {
        if (kind === "Class" && schema.types.includes(name)) {
          classes.set(subject.value, name);
          const i = subject.value.lastIndexOf("Class_");
          if (i !== -1) bases.add(subject.value.slice(0, i) + "Individual_");
        } else if (kind !== "Class") {
          const prop = schema.props.find(
            (p) =>
              p.name === name &&
              p.kind === (kind === "ObjectProperty" ? "relation" : "data"),
          );
          if (prop)
            props.set(subject.value, {
              ...prop,
              range: ontology.getObjects(subject, rdfs + "range", null)[0]
                ?.value,
            });
        }
      }
    }
  }
  const nodes = [],
    edges = [],
    values = [],
    byIRI = new Map(),
    used = new Set();
  const declared = new Set(
    [
      "Class",
      "ObjectProperty",
      "DatatypeProperty",
      "AnnotationProperty",
      "Ontology",
    ].map((k) => owl + k),
  );
  for (const subject of graph.getSubjects(null, null, null)) {
    if (subject.termType !== "NamedNode")
      fail("빈 노드는 지원하지 않습니다. 개체에 IRI를 지정하세요.");
    const iri = subject.value;
    const types = graph.getObjects(subject, type, null).map((o) => o.value);
    if (types.some((t) => declared.has(t))) {
      if (types.some((t) => !declared.has(t)))
        fail("선언과 개체 유형이 혼합되었습니다. " + iri);
      continue;
    }
    const names = types
      .filter((t) => t !== owl + "NamedIndividual")
      .map(
        (t) => classes.get(t) || fail("현재 온톨로지에 없는 유형입니다. " + t),
      );
    const chosen = one(
      names.filter((t) => names.every((parent) => schema.matches(t, parent))),
    );
    if (!chosen) fail("한 개체의 유형을 결정할 수 없습니다. " + iri);
    const prefix = [...bases].find((base) => iri.startsWith(base));
    // Preserve Studio IDs. External IRIs stay distinct even if their local names are equal.
    const id = cell(
      prefix ? decodeURIComponent(iri.slice(prefix.length)) : iri,
      iri,
    );
    if (used.has(id)) fail("중복된 개체 ID " + id);
    used.add(id);
    const namesForNode = labels(graph, subject);
    const label = cell(
      (namesForNode.find((n) => n.language === "ko") || namesForNode[0])
        ?.value || id,
      iri,
    );
    const node = { id, label, type: chosen };
    nodes.push(node);
    byIRI.set(iri, node);
  }
  if (!nodes.length)
    fail(
      "가져올 개체가 없습니다. rdf:type과 현재 모델의 클래스 IRI를 확인하세요.",
    );
  for (const { subject, predicate, object } of graph) {
    const n = byIRI.get(subject.value);
    const iri = predicate.value;
    if (
      !n ||
      [
        type,
        rdfs + "label",
        rdfs + "comment",
        "urn:onto-studio:sourceEvidence",
      ].includes(iri)
    )
      continue;
    const p = props.get(iri);
    if (!p || !schema.matches(n.type, p.subject))
      fail(n.label + " · 현재 유형에 없는 속성입니다. " + iri);
    if (p.kind === "relation") {
      const target = byIRI.get(object.value);
      if (
        object.termType !== "NamedNode" ||
        !target ||
        !schema.matches(target.type, p.object)
      )
        fail(
          n.label +
            " · " +
            p.name +
            "의 대상 개체와 유형을 확인하세요. " +
            object.value,
        );
      edges.push({ source: n.id, property: p.name, target: target.id });
    } else {
      if (object.termType !== "Literal" || object.datatype.value !== p.range)
        fail(n.label + " · " + p.name + "의 자료형을 확인하세요. " + p.range);
      values.push({
        source: n.id,
        property: p.name,
        value: literal(object.value, p.object, p.name),
      });
    }
  }
  return { nodes, edges, values };
}

function restore(config, tables, schema) {
  if (
    config.version !== 1 ||
    !Array.isArray(config.tables) ||
    config.tables.length !== tables.length
  )
    fail("현재 표와 일치하는 매핑 파일을 선택하세요.");
  const next = tables.map((t) => {
    const item = one(config.tables.filter((c) => c.name === t.name));
    if (
      !item ||
      !Array.isArray(item.columns) ||
      t.columns.length !== item.columns.length ||
      t.columns.some((c) => !item.columns.includes(c)) ||
      !isObject(item.mapping)
    )
      fail(t.name + " · 파일 이름과 열 구성을 확인하세요.");
    return {
      ...t,
      type: item.type,
      key: item.key,
      label: item.label,
      mapping: item.mapping,
    };
  });
  convert(next, schema);
  return next;
}

function saveMapping(tables) {
  const config = {
    version: 1,
    tables: tables.map(({ name, columns, type, key, label, mapping }) => ({
      name,
      columns,
      type,
      key,
      label,
      mapping,
    })),
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(config, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "ontology-mapping.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DataImport({ facts, ttl, onImport, busy }) {
  const files = useRef(),
    folder = useRef(),
    config = useRef(),
    kg = useRef();
  const [tables, setTables] = useState([]),
    [active, setActive] = useState(""),
    [direct, setDirect] = useState(null);
  const [status, notify] = useState(""),
    [error, failWith] = useState(""),
    [working, wait] = useState(false);
  const [paste, edit] = useState("");
  const schema = useMemo(() => schemaFor(facts || []), [facts]);
  const table = tables.find((t) => t.name === active) || tables[0];
  const result = useMemo(() => {
    if (direct?.rdf) {
      try {
        return turtleGraph(direct.rdf, ttl, schema);
      } catch (e) {
        return { error: e.message };
      }
    }
    if (!tables.length) return null;
    try {
      return convert(tables, schema);
    } catch (e) {
      return { error: e.message };
    }
  }, [tables, schema, direct, ttl]);
  const locked = busy || working;
  async function run(task) {
    if (locked) return;
    wait(true);
    failWith("");
    notify("");
    try {
      await task();
    } catch (e) {
      failWith(e.message);
    } finally {
      wait(false);
    }
  }
  async function load(source) {
    const items = await source;
    const next = [],
      skipped = [];
    for (const { name, file, error } of items) {
      if (error) fail(name + " · " + error);
      if (
        !formats.split(",").includes("." + ext(name)) ||
        file.name.startsWith("~$")
      ) {
        skipped.push(name);
        continue;
      }
      notify("읽는 중 · " + name);
      try {
        if (ext(name) === "ttl") {
          if (tables.length || direct || items.length !== 1)
            fail("Turtle 파일은 따로 선택하세요.");
          const rdf = new TextDecoder("utf-8", { fatal: true }).decode(
            await file.arrayBuffer(),
          );
          if (!rdf.trim()) fail("빈 Turtle 파일입니다.");
          setDirect({ rdf, name });
          notify("");
          return;
        }
        const data = await readTables(file, name);
        if (data.direct) {
          if (tables.length || direct || items.length !== 1)
            fail("기존 KG 파일은 표와 섞지 말고 따로 선택하세요.");
          setDirect(file);
          notify("");
          return;
        }
        for (const t of data) {
          if ([...tables, ...next].some((o) => o.name === t.name))
            fail("이미 같은 이름의 표가 있습니다. " + t.name);
          next.push(defaults(initial(t, schema)));
        }
      } catch (e) {
        fail(name + " · " + e.message);
      }
    }
    if (!next.length) fail("지원하는 데이터 파일이 없습니다.");
    const combined = [...tables, ...next];
    setTables(
      combined.map((t) =>
        next.includes(t) ? suggest(t, combined, schema) : t,
      ),
    );
    setActive(next[0].name);
    notify(
      skipped.length
        ? "지원하지 않는 파일 " + skipped.length + "개를 제외했습니다."
        : "",
    );
  }
  function change(update) {
    failWith("");
    notify("");
    setTables(tables.map((t) => (t === table ? { ...t, ...update } : t)));
  }
  async function submit() {
    const source =
      direct?.name ||
      (tables.length === 1 ? tables[0].name : tables.length + "개 표");
    const file =
      (direct instanceof File ? direct : null) ||
      new File([JSON.stringify(result)], source.slice(-200) + ".kg.json", {
        type: "application/json",
      });
    await onImport(file);
  }
  const options = table ? choices(table, tables, schema) : [];
  return (
    <div
      className="dataImport"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!locked && !direct) run(() => load(dropped(e.dataTransfer)));
      }}
    >
      <fieldset disabled={!!locked}>
        <input
          hidden
          ref={files}
          type="file"
          aria-label="데이터 파일"
          multiple
          accept={formats}
          onChange={(e) => {
            const items = picked(e.target.files);
            e.target.value = "";
            if (items.length) run(() => load(items));
          }}
        />
        <input
          hidden
          ref={folder}
          type="file"
          aria-label="데이터 폴더"
          multiple
          webkitdirectory=""
          onChange={(e) => {
            const items = picked(e.target.files);
            e.target.value = "";
            if (items.length) run(() => load(items));
          }}
        />
        <input
          hidden
          ref={config}
          type="file"
          aria-label="매핑 파일"
          accept=".json"
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (file)
              run(async () => {
                const saved = restore(
                  JSON.parse(await file.text()),
                  tables,
                  schema,
                );
                setTables(saved);
                notify("매핑을 적용했습니다.");
              });
          }}
        />
        <input
          hidden
          ref={kg}
          type="file"
          aria-label="KG 파일"
          accept=".json,.json.gz,.gz"
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (file) run(() => onImport(file));
          }}
        />
        {!direct && (
          <div className={"diIntro" + (!table ? " kgWelcome" : "")}>
            <div>
              <h2>데이터 가져오기</h2>
              <p>
                파일이나 폴더를 놓고 각 표를 온톨로지에 연결하세요. 첫 행은 열
                이름으로 사용합니다.
              </p>
            </div>
            <div className="diBar">
              <button className="primary" onClick={() => files.current.click()}>
                <Files />
                데이터 파일 선택
              </button>
              <button
                className="outline"
                onClick={() => folder.current.click()}
              >
                <FolderOpen />
                폴더 선택
              </button>
            </div>
          </div>
        )}
        {!table && !direct && (
          <>
            <div className="diBox">
              <b>지원하는 데이터 형식</b>
              <p>CSV · TSV · Excel(.xlsx) · JSON · JSONL · Turtle(.ttl)</p>
              <p>
                JSON 객체 배열이나 표 이름별 배열을 읽습니다. Excel의 시트와
                하위 폴더의 파일도 각각 하나의 표가 됩니다.
              </p>
              <p>Turtle은 현재 온톨로지의 클래스·속성 IRI를 사용하는 개체 파일 하나를 선택하세요.</p>
              <details>
                <summary>JSON 직접 입력</summary>
                <textarea
                  value={paste}
                  onChange={(e) => edit(e.target.value)}
                  aria-label="JSON 입력"
                  placeholder={'[{"id":"1","이름":"김하늘"}]'}
                />
                <button
                  className="outline"
                  disabled={!paste.trim()}
                  onClick={() =>
                    run(() =>
                      load([
                        {
                          file: new File([paste], "입력.json"),
                          name: "입력.json",
                        },
                      ]),
                    )
                  }
                >
                  입력한 JSON 읽기
                </button>
              </details>
            </div>
            <div className="diBox diIntro">
              <div>
                <b>기존 프로젝트 KG 연결</b>
                <p>
                  nodes, edges, values 배열이 있는 JSON 또는 JSON.gz를 변환 없이
                  전송합니다.
                </p>
              </div>
              <button className="outline" onClick={() => kg.current.click()}>
                <Database />
                KG 파일 선택
              </button>
            </div>
          </>
        )}
        {table && (
          <>
            <div className="diBox">
              <div className="diBar">
                <b>표와 열 매핑</b>
                <span className="grow" />
                <button
                  className="outline"
                  onClick={() => config.current.click()}
                >
                  <Upload />
                  매핑 불러오기
                </button>
                <button
                  className="outline"
                  disabled={!!result.error}
                  onClick={() => saveMapping(tables)}
                >
                  <Download />
                  매핑 저장
                </button>
              </div>
              <p>
                열 이름을 기준으로 제안했습니다. 유형과 키를 먼저 확인하세요.
                외래 키는 연결할 표의 기본 키와 일치해야 합니다.
              </p>
              <div className="diBar diTables">
                {tables.map((t) => (
                  <button
                    key={t.name}
                    aria-pressed={t === table}
                    onClick={() => setActive(t.name)}
                  >
                    {t.name} · {t.rows.length.toLocaleString()}행
                  </button>
                ))}
              </div>
              <div className="diBar diTools">
                {[
                  ["개체 유형", "type", schema.types],
                  ["기본 키", "key", table.columns],
                  ["표시 이름", "label", table.columns],
                ].map(([title, field, items]) => (
                  <label key={field}>
                    {title}
                    <select
                      aria-label={title}
                      value={table[field]}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (field !== "type") return change({ [field]: value });
                        const next = defaults({ ...table, type: value });
                        change(
                          suggest(
                            next,
                            tables.map((t) => (t === table ? next : t)),
                            schema,
                          ),
                        );
                      }}
                    >
                      <option value="">
                        {field === "label" ? "기본 키 사용" : "선택하세요"}
                      </option>
                      {items.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  className="outline"
                  onClick={() => change(suggest(table, tables, schema))}
                >
                  열 자동 매핑
                </button>
                <button
                  className="outline"
                  onClick={() => {
                    const rest = tables.filter((t) => t !== table);
                    setTables(rest);
                    setActive(rest[0]?.name || "");
                    failWith("");
                    notify("");
                  }}
                >
                  <X />표 제외
                </button>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>원본 열</th>
                    <th>값 미리보기</th>
                    <th>속성 또는 관계</th>
                  </tr>
                </thead>
                <tbody>
                  {table.columns.map((column) => {
                    const rule = Object.hasOwn(table.mapping, column)
                      ? table.mapping[column]
                      : null;
                    const chosen = rule
                      ? options.findIndex(
                          (p) => JSON.stringify(p) === JSON.stringify(rule),
                        )
                      : -1;
                    return (
                      <tr key={column}>
                        <td>{column}</td>
                        <td>
                          {table.rows
                            .slice(0, 3)
                            .map((r) => r.values[column] || "—")
                            .join(" · ")}
                        </td>
                        <td>
                          <select
                            aria-label={column + " 매핑"}
                            value={!rule ? "" : chosen < 0 ? "invalid" : chosen}
                            onChange={(e) => {
                              const mapping = { ...table.mapping };
                              if (e.target.value === "") delete mapping[column];
                              else
                                Object.defineProperty(mapping, column, {
                                  value: options[Number(e.target.value)],
                                  enumerable: true,
                                  configurable: true,
                                });
                              change({ mapping });
                            }}
                          >
                            <option value="">매핑하지 않음</option>
                            {rule && chosen < 0 && (
                              <option value="invalid" disabled>
                                다시 선택하세요
                              </option>
                            )}
                            {options.map((p, i) => (
                              <option key={i} value={i}>
                                {p.target
                                  ? (p.inverse ? "← " : "→ ") +
                                    p.name +
                                    " · " +
                                    p.target
                                  : "속성 · " +
                                    p.name +
                                    " (" +
                                    p.datatype +
                                    ")"}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p>
                → 현재 표에서 대상 표로 연결합니다. ← 대상 표에서 현재 표로
                연결합니다. 빈 속성값과 빈 외래 키는 건너뜁니다.
              </p>
            </div>
          </>
        )}
        {direct && (
          <div className="diBox diBar">
            <b>{direct.name}</b>
            <span>
              {direct.rdf
                ? "Turtle의 개체·대표 이름·관계·속성값을 가져옵니다. 외부 IRI는 프로젝트 ID로 사용하며 스키마와 주석은 가져오지 않습니다."
                : "기존 KG 형식 · 가져올 때 서버에서 검사합니다."}
            </span>
            <button
              onClick={() => {
                setDirect(null);
                failWith("");
              }}
            >
              <X />
              선택 취소
            </button>
          </div>
        )}
        {status && !error && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        {(table || direct) && (
          <div className="diBox diFinal">
            {result?.error ? (
              <p role="alert">{result.error}</p>
            ) : (
              result && (
                <>
                  <b>가져올 데이터 미리보기</b>
                  <p>
                    개체 {result.nodes.length.toLocaleString()}개 · 관계{" "}
                    {result.edges.length.toLocaleString()}개 · 속성값{" "}
                    {result.values.length.toLocaleString()}개
                  </p>
                  <div className="diExample">
                    {[
                      ...result.nodes
                        .slice(0, 1)
                        .map((n) => n.label + " (" + n.type + ") · ID " + n.id),
                      ...result.edges
                        .slice(0, 1)
                        .map(
                          (e) =>
                            e.source + " → " + e.property + " → " + e.target,
                        ),
                      ...result.values
                        .slice(0, 1)
                        .map(
                          (v) =>
                            v.source + " · " + v.property + " = " + v.value,
                        ),
                    ].map((s, i) => (
                      <div key={i}>{s}</div>
                    ))}
                  </div>
                </>
              )
            )}
            <div className="diBar">
              <span className="grow" />
              <button
                className="primary"
                disabled={!!result?.error}
                onClick={() => run(submit)}
              >
                가져오기 <ArrowRight />
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </div>
  );
}
