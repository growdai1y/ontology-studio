// Synthetic cafe receipts. Keep the first five evidence lines compatible with 1.2.0.
const fs = require("node:fs");
const folder = "examples/practice/";
const graph = require("../examples/practice/cafe-kg-v120.json");
const { nodes, edges, values } = graph;
const lines = fs
  .readFileSync(folder + "가상주문.txt", "utf8")
  .split(/\r?\n/)
  .slice(0, 5);
const menu = [
  ["아메리카노", 4000],
  ["치즈케이크", 6000],
  ["카페라테", 4800],
  ["바닐라라테", 5300],
  ["플랫화이트", 5000],
  ["콜드브루", 4900],
  ["말차라테", 5600],
  ["자몽 에이드", 5800],
  ["얼그레이", 4500],
  ["딸기 스무디", 6200],
  ["소금빵", 3500],
  ["버터 크루아상", 3900],
  ["초코 브라우니", 4200],
  ["블루베리 스콘", 3800],
  ["티라미수", 6500],
  ["휘낭시에", 2900],
];
const people = [
  "김하늘",
  "박서윤",
  "최유진",
  "정도현",
  "이봄",
  "윤지호",
  "한나래",
  "김세진",
];
const stores = ["성수점", "연남점", "광화문점"];
// Order times, returning members, branches, tender and menu quantities
const receipts = [
  [
    "01T10:28",
    1,
    0,
    "간편결제",
    [
      [2, 1],
      [10, 2],
    ],
  ],
  [
    "01T11:12",
    2,
    1,
    "카드",
    [
      [5, 2],
      [7, 1],
      [11, 2],
    ],
  ],
  ["01T11:44", 3, 2, "현금", [[0, 1]]],
  [
    "01T12:15",
    4,
    1,
    "카드",
    [
      [6, 1],
      [14, 1],
    ],
  ],
  [
    "01T13:07",
    5,
    2,
    "간편결제",
    [
      [3, 2],
      [4, 1],
      [12, 2],
    ],
  ],
  [
    "01T14:25",
    0,
    0,
    "카드",
    [
      [8, 1],
      [13, 1],
    ],
  ],
  [
    "01T16:20",
    6,
    1,
    "간편결제",
    [
      [9, 2],
      [15, 4],
    ],
  ],
  [
    "02T08:32",
    7,
    2,
    "카드",
    [
      [0, 4],
      [2, 2],
      [10, 6],
    ],
  ],
  [
    "02T09:10",
    1,
    0,
    "현금",
    [
      [4, 1],
      [11, 1],
    ],
  ],
  [
    "02T12:43",
    3,
    2,
    "카드",
    [
      [2, 1],
      [12, 1],
      [15, 1],
    ],
  ],
  [
    "02T15:10",
    6,
    1,
    "간편결제",
    [
      [5, 2],
      [6, 1],
      [1, 2],
    ],
  ],
  // Three customers around the May threshold and two June purchases.
  ["15T10:10", 0, 0, "카드", [[5, 15], [12, 1]]],
  ["22T09:20", 6, 1, "간편결제", [[4, 10]]],
  ["31T23:55", 7, 2, "카드", [[3, 9], [6, 1]]],
  ["06-01T00:05", 7, 2, "카드", [[0, 1]]],
  ["06-02T15:30", 0, 0, "카드", [[0, 1]]],
];
const node = (id, type, label, row) => {
  if (nodes.some((n) => n.id === id)) return false;
  nodes.push({ id, type, label, row });
  return true;
};
const edge = (source, property, target, row) =>
  edges.push({ source, property, target, row });
const value = (source, property, v, row) =>
  values.push({ source, property, value: String(v), row });
let line = 2;
receipts.forEach(([time, person, branch, payment, items], index) => {
  const number = 1043 + index,
    order = "order" + (index + 2),
    guest = "guest" + (person + 1),
    store = "store" + (branch + 1),
    pay = "pay" + (index + 2),
    date = (time.includes("-") ? "2026-" : "2026-05-") + time + ":00";
  const cost = items.reduce((sum, [m, q]) => sum + menu[m][1] * q, 0);
  let row = lines.push(
    people[person] + " 회원 · " + date + " · 주문 " + number + " 생성",
  );
  node(guest, "회원", people[person], row);
  node(order, "주문", "주문 " + number, row);
  edge(guest, "생성", order, row);
  value(order, "주문번호", number, row);
  value(order, "주문시각", date, row);
  row = lines.push(
    "주문 " +
      number +
      " 정산 · " +
      payment +
      " 결제 " +
      number +
      " · 결제금액 " +
      cost +
      "원",
  );
  node(pay, "결제", payment + " 결제 " + number, row);
  edge(pay, "정산", order, row);
  value(pay, "결제금액", cost, row);
  row = lines.push("주문 " + number + " 수령 매장 지정 · " + stores[branch]);
  if (node(store, "매장", stores[branch], row))
    value(store, "매장명", stores[branch], row);
  edge(order, "지정", store, row);
  items.forEach(([m, q]) => {
    const [name, price] = menu[m],
      item = "line" + ++line,
      id = m === 0 ? "drink1" : m === 1 ? "cake1" : "menu" + m;
    row = lines.push(
      "주문 " +
        number +
        " 포함 항목 " +
        line +
        " · 참조 메뉴 " +
        name +
        " · 판매가격 " +
        price +
        "원 · 수량 " +
        q +
        " · 소계 " +
        price * q +
        "원",
    );
    node(item, "주문항목", "항목 " + line, row);
    edge(order, "포함", item, row);
    value(item, "수량", q, row);
    if (node(id, m === 1 || m >= 10 ? "디저트" : "음료", name, row))
      value(id, "판매가격", price, row);
    edge(item, "참조", id, row);
  });
});
fs.writeFileSync(
  folder + "cafe-kg.json",
  JSON.stringify(graph, null, 2) + "\n",
);
fs.writeFileSync(folder + "가상주문.txt", lines.join("\n") + "\n");
console.log(nodes.length, edges.length, values.length, lines.length, line);
