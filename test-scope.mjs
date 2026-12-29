import assert from "node:assert/strict";
import { indexGraph, scopeGraph, overview } from "./graph-scope.mjs";
function graph(n, edges) {
  const nodes = Array.from({ length: n }, (_, id) => ({
    id,
    label: "항목 " + id,
    items: [],
    ref: id,
  }));
  return {
    nodes,
    edges: edges.map(([a, b, sub], i) => ({ a, b, sub, ref: n + i })),
    byName: new Map(nodes.map((n) => [n.id, n])),
  };
}
function view(source, root = null, all = false, branches = new Map()) {
  return scopeGraph(source, indexGraph(source, false), root, all, branches);
}
const tree = graph(6, [
  [1, 0, true],
  [2, 1, true],
  [3, 2, true],
  [4, 3, true],
  [5, 4, true],
]);
assert.deepEqual(
  view(tree).nodes.map((n) => n.id),
  [0, 1, 2],
);
assert.equal(view(tree, null, false, new Map([[2, 12]])).nodes.length, 4);
assert.equal(view(tree, null, false, new Map([[0, 0]])).nodes.length, 1);
const cycle = graph(8, [
  [0, 1],
  [1, 2],
  [2, 0],
  [3, 3],
  [5, 6],
  [5, 7],
  [6, 7],
]);
assert.equal(view(cycle, null, true).edges.length, 7);
assert.equal(view(cycle, null, true).nodes.length, 8);
const wide = graph(
  1000,
  Array.from({ length: 999 }, (_, i) => [0, i + 1]),
);
assert.equal(view(wide).nodes.length, 13);
assert.equal(view(wide).more[0].left, 987);
assert.equal(view(wide, 0, false, new Map([[0, 24]])).nodes.length, 25);
const dense = view(wide, null, true);
assert.equal(overview(dense, true).edges.length, 999);
assert.equal(overview(dense, true).nodes.length, 1000);
const chain = graph(
  1000,
  Array.from({ length: 999 }, (_, i) => [i, i + 1]),
);
assert.equal(view(chain).nodes.length, 3);
assert.equal(view(chain, 500).nodes.at(-1).id, 502);
assert.equal(view(chain, null, true).nodes.length, 1000);
console.log(
  "Hierarchy, cycles, isolated nodes, wide and deep 1000-node graph scopes OK",
);

const bush = graph(
  1000,
  Array.from({ length: 999 }, (_, i) => [Math.floor(i / 12), i + 1]),
);
assert(view(bush).nodes.length <= 32);
assert.equal(view(bush, null, true).nodes.length, 1000);
