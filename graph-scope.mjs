// Traverse hierarchy from parent to child without changing RDF arrow direction.
export function indexGraph(graph, cafe) {
  const { nodes, edges, byName } = graph;
  const branches = new Map(nodes.map((n) => [n.id, []])),
    incoming = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    const [a, b] = e.sub ? [e.b, e.a] : [e.a, e.b];
    if (!branches.has(a) || !branches.has(b)) continue;
    branches.get(a).push({ to: b, edge: e });
    incoming.get(b).push({ from: a, edge: e });
  }
  const orders = cafe ? nodes.filter((n) => /^order\d+$/.test(n.id)) : [];
  const roots = nodes
    .filter((n) => !incoming.get(n.id).length)
    .map((n) => n.id);
  const seen = new Set(roots),
    queue = roots.slice();
  let cursor = 0;
  // Also seed closed cycles and disconnected components.
  function visit() {
    for (; cursor < queue.length; cursor++)
      for (const { to } of branches.get(queue[cursor]))
        if (!seen.has(to)) {
          queue.push(to);
          seen.add(to);
        }
  }
  visit();
  for (const n of nodes)
    if (!seen.has(n.id)) {
      roots.push(n.id);
      queue.push(n.id);
      seen.add(n.id);
      visit();
    }
  const search = [];
  for (const n of nodes) {
    search.push({ ...n, anchor: n.id, caption: n.type || "" });
    for (const a of n.items)
      search.push({ ...a, anchor: n.id, caption: n.label });
  }
  for (const e of edges)
    search.push({
      ...e,
      anchor: e.sub ? e.b : e.a,
      caption: byName.get(e.a).label + " → " + byName.get(e.b).label,
    });
  return { branches, incoming, roots, orders, search };
}

export function scopeGraph(graph, index, root, whole, overrides, priority) {
  const { branches, roots, orders, incoming } = index;
  const seeds = whole ? roots : root != null ? [root] : roots.slice(0, 8);
  const levels = new Map(seeds.map((id) => [id, 0])),
    queue = seeds.slice();
  const edges = new Set(),
    open = new Set(),
    more = [];
  // Include a receipt's customer and payment as context, not their other receipts.
  if (!whole && orders.some((o) => o.id === root))
    for (const { from, edge } of incoming.get(root)) {
      levels.set(from, 2);
      queue.push(from);
      if (!overrides.has(from) && branches.get(from).length === 1)
        open.add(from);
      if (overrides.get(from) !== 0) edges.add(edge);
    }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i],
      depth = levels.get(id);
    const children = branches.get(id) || [];
    // A wide second level should never turn the initial view into a full export.
    const initial = depth < 2 ? Math.min(12, Math.max(0, 32 - levels.size)) : 0;
    const limit = overrides.get(id) ?? (whole ? Infinity : initial);
    if (!limit || !children.length) continue;
    open.add(id);
    if (limit < children.length)
      more.push({ id, limit, left: children.length - limit });
    for (let j = 0; j < children.length; j++) {
      const { to, edge } = children[j];
      if (j >= limit && edge.ref !== priority) continue;
      edges.add(edge);
      if (!levels.has(to)) {
        levels.set(to, depth + 1);
        queue.push(to);
      }
    }
  }
  return {
    nodes: graph.nodes.filter((n) => levels.has(n.id)),
    edges: graph.edges.filter((e) => edges.has(e)),
    byName: graph.byName,
    open,
    levels,
    more,
  };
}

// Linear-size layout for the complete network. Bypass Dagre's expensive edge
// ranking on large or dense selections and distribute wide levels over lanes.
export function overview(graph, details) {
  const groups = new Map(),
    nodes = [],
    byId = new Map();
  for (const n of graph.nodes) {
    const lvl = graph.levels.get(n.id);
    if (!groups.has(lvl)) groups.set(lvl, []);
    groups.get(lvl).push(n);
  }
  const rows = Math.max(4, Math.ceil(Math.sqrt(graph.nodes.length * 1.8)));
  let left = 26,
    bottom = 0;
  for (const group of [...groups].sort(([a], [b]) => a - b).map((e) => e[1])) {
    let y = 20;
    for (let i = 0; i < group.length; i++) {
      if (i && i % rows === 0) {
        left += 390;
        y = 20;
      }
      const n = group[i],
        items = details ? n.items : [];
      const height = (n.type ? 57 : 46) + items.length * 25;
      const v = {
        ...n,
        x: left + 104,
        y: y + height / 2,
        width: 208,
        height,
        items,
      };
      nodes.push(v);
      byId.set(n.id, v);
      y += height + 38;
      bottom = Math.max(y, bottom);
    }
    left += 400;
  }
  const lanes = new Map();
  const edges = graph.edges.map((e) => {
    const a = byId.get(e.a),
      b = byId.get(e.b),
      sgn = a.x <= b.x ? 1 : -1;
    const lane = lanes.get(a.id) || 0;
    lanes.set(a.id, lane + 1);
    const start = { x: a.x + sgn * 104, y: a.y },
      end = { x: b.x - sgn * 104, y: b.y };
    const x = start.x + sgn * 90,
      y = start.y + ((lane % 7) - 3) * 12;
    if (a.x === b.x) {
      end.x = start.x;
      if (a === b) end.y += 12;
    }
    return {
      ...e,
      x,
      y,
      width: 146,
      points: [start, { x, y }, { x: x + sgn * 5, y: end.y }, end],
    };
  });
  return { nodes, edges, width: left, height: bottom };
}
