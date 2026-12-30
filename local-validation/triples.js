import { createElement as h, useState, useMemo } from "react";
export function StudioTriples({ snapshot }) {
  const [term, search] = useState("");
  const [subject, focus] = useState(null);
  const [column, select] = useState("");
  const [page, go] = useState(0);
  const [compact, toggle] = useState(true);
  const names = { s: "주어", p: "술어", o: "목적어" };
  const keys = Object.keys(names);
  const prefixes = [
    ["http://www.w3.org/1999/02/22-rdf-syntax-ns#", "rdf:"],
    ["http://www.w3.org/2000/01/rdf-schema#", "rdfs:"],
    ["http://www.w3.org/2002/07/owl#", "owl:"],
    ["http://www.w3.org/2001/XMLSchema#", "xsd:"],
  ];
  function iri(value) {
    for (const [base, prefix] of prefixes)
      if (value.startsWith(base)) return prefix + value.slice(base.length);
    return value;
  }
  function format(node, short) {
    if (node.type === "uri")
      return short ? iri(node.value) : "<" + node.value + ">";
    if (node.type === "bnode") return "_:" + node.value;
    const lang = node["xml:lang"];
    const type =
      node.datatype || (lang ? "" : "http://www.w3.org/2001/XMLSchema#string");
    return (
      JSON.stringify(node.value) +
      (lang ? "@" + lang : "^^" + (short ? iri(type) : "<" + type + ">"))
    );
  }
  const labels = useMemo(() => {
    const values = new Map();
    for (const { s, p, o } of snapshot.rows) {
      if (
        s.type !== "uri" ||
        p.value !== "http://www.w3.org/2000/01/rdf-schema#label" ||
        o.type !== "literal"
      )
        continue;
      if (!values.has(s.value) || /^ko(-|$)/i.test(o["xml:lang"] || ""))
        values.set(s.value, o.value);
    }
    return values;
  }, [snapshot]);
  function label(node) {
    return node.type === "uri" ? labels.get(node.value) || "" : "";
  }
  function display(node) {
    const name = label(node);
    if (!compact || !name) return format(node, compact);
    return h("strong", { title: format(node, false) }, name);
  }
  const rows = useMemo(() => {
    const q = term.trim().toLowerCase();
    const subset = subject
      ? snapshot.rows.filter((r) => format(r.s, false) === subject)
      : snapshot.rows;
    if (!q) return subset;
    return subset.filter((row) =>
      (column ? [column] : keys).some((k) =>
        (
          label(row[k]) +
          " " +
          format(row[k], true) +
          " " +
          format(row[k], false)
        )
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [term, column, snapshot, subject, labels]);
  const total = Math.ceil(rows.length / 20);
  const bar = {
    display: "flex",
    gap: "10px",
    alignItems: "center",
    flexWrap: "wrap",
  };
  const cell = {
    padding: "11px 12px",
    textAlign: "left",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    verticalAlign: "top",
    fontSize: "13px",
    lineHeight: "1.6",
    borderBottom: "1px solid #e1e9e7",
  };
  return h(
    "section",
    { className: "queryResults", "aria-label": "Fuseki 트리플 목록" },
    h(
      "p",
      null,
      "조회 시각 " +
        new Date(snapshot.checkedAt).toLocaleString("ko-KR") +
        " · 로컬 Fuseki 조회 후 종료 · 추론 전 명시된 문장",
    ),
    subject &&
      h(
        "p",
        { style: { overflowWrap: "anywhere" } },
        subject,
        " ",
        h(
          "button",
          {
            onClick: () => {
              focus(null);
              go(0);
            },
          },
          "주어 필터 해제",
        ),
      ),
    h(
      "div",
      { style: bar },
      h(
        "select",
        {
          "aria-label": "검색 범위",
          value: column,
          onChange: (e) => {
            select(e.target.value);
            go(0);
          },
        },
        h("option", { value: "" }, "전체 열"),
        keys.map((k) => h("option", { key: k, value: k }, names[k])),
      ),
      h("input", {
        type: "search",
        style: { flex: 1, minWidth: "180px" },
        "aria-label": "트리플 검색",
        placeholder: "이름, IRI, 값, 언어 태그, 데이터 타입 검색",
        value: term,
        onChange: (e) => {
          search(e.target.value);
          go(0);
        },
      }),
      h(
        "button",
        { className: "outline", onClick: () => toggle(!compact) },
        compact ? "전체 IRI 표시" : "축약 표시",
      ),
    ),
    h(
      "div",
      { style: { ...bar, margin: "14px 0" } },
      h(
        "strong",
        { role: "status", style: { flex: 1 } },
        rows.length + " / " + snapshot.rows.length + "개 트리플",
      ),
      h(
        "button",
        {
          className: "outline",
          disabled: page === 0,
          onClick: () => go(page - 1),
        },
        "이전",
      ),
      h("span", null, (total ? page + 1 : 0) + " / " + total),
      h(
        "button",
        {
          className: "outline",
          disabled: page + 1 >= total,
          onClick: () => go(page + 1),
        },
        "다음",
      ),
    ),
    h(
      "table",
      {
        style: {
          width: "100%",
          tableLayout: "fixed",
          borderCollapse: "collapse",
          userSelect: "text",
        },
      },
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          keys.map((k) =>
            h(
              "th",
              {
                key: k,
                scope: "col",
                style: { ...cell, background: "#eaf4ef" },
              },
              names[k],
            ),
          ),
        ),
      ),
      h(
        "tbody",
        null,
        rows.slice(page * 20, page * 20 + 20).map((row, i) =>
          h(
            "tr",
            { key: i },
            keys.map((k) =>
              h(
                "td",
                { key: k, title: format(row[k], false), style: cell },
                k !== "s"
                  ? display(row[k])
                  : h(
                      "button",
                      {
                        style: {
                          display: "block",
                          height: "auto",
                          width: "100%",
                          padding: 0,
                          whiteSpace: "normal",
                          overflowWrap: "anywhere",
                          textAlign: "left",
                          color: "#076551",
                          fontSize: "inherit",
                          lineHeight: "inherit",
                        },
                        onClick: () => {
                          focus(format(row.s, false));
                          search("");
                          go(0);
                        },
                      },
                      display(row.s),
                    ),
              ),
            ),
          ),
        ),
      ),
    ),
    !rows.length && h("p", null, "검색 결과가 없습니다."),
  );
}
