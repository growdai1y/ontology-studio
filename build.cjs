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
    REQ_TEXT: JSON.stringify(
      fs.readFileSync("examples/requirements.txt", "utf8"),
    ),
    DICT_TEXT: JSON.stringify(
      fs.readFileSync("examples/dictionary.csv", "utf8"),
    ),
    DEMO_TTL: JSON.stringify(fs.readFileSync("examples/hermit.ttl", "utf8")),
    WORKER_SOURCE: JSON.stringify(worker),
    "process.env.NODE_ENV": '"production"',
  },
}).outputFiles[0].text;
fs.writeFileSync(
  "index.html",
  `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Onto Studio</title><style>${fs.readFileSync("style.css")}</style><body><div id="root"></div><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`,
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
