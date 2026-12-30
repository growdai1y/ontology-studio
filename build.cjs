const fs = require("fs");
const worker = require("esbuild").buildSync({
  entryPoints: ["engine.js"],
  bundle: true,
  minify: true,
  write: false,
  loader: { ".wasm": "binary" },
  define: { "import.meta.url": '""' },
}).outputFiles[0].text;
const js = require("esbuild").buildSync({
  entryPoints: ["main.jsx"],
  bundle: true,
  minify: true,
  write: false,
  define: {
    SHAPES: JSON.stringify(
      fs.readFileSync("examples/order-shapes.ttl", "utf8"),
    ),
    SAMPLE_ROWS: JSON.stringify(
      fs
        .readFileSync("examples/practice/가상주문.txt", "utf8")
        .trim()
        .split(/\r?\n/),
    ),
    PRACTICE_FILES: JSON.stringify(
      ["요구사항정의서.txt", "용어사전.csv", "속성정의서.csv"].map((name) => ({
        name,
        text: fs.readFileSync("examples/practice/" + name, "utf8"),
      })),
    ),
    WORKER_SOURCE: JSON.stringify(worker),
    "process.env.NODE_ENV": '"production"',
  },
}).outputFiles[0].text;
fs.writeFileSync(
  "index.html",
  `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ontology Studio · AI 온톨로지</title><style>${fs.readFileSync("style.css") + "\n" + fs.readFileSync("local-validation/storage.css") + "\n" + fs.readFileSync("data-import.css")}</style><body><div id="root"></div><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`,
);
require("esbuild").buildSync({
  entryPoints: ["backend/api.cjs"],
  outfile: "backend/runtime.cjs",
  bundle: true,
  platform: "node",
  target: "node20",
});
fs.writeFileSync(
  "java/launcher/src/main/resources/editor.html.gz",
  require("node:zlib").gzipSync(
    fs
      .readFileSync("index.html", "utf8")
      .replace("<script>", "<script>window.javaEngine=true;"),
  ),
);
