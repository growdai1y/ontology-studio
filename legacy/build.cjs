const fs = require("fs");
const js = require("esbuild").buildSync({
  entryPoints: ["main.jsx"],
  bundle: true,
  minify: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles[0].text;
fs.writeFileSync(
  "index.html",
  `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ontology Studio</title><style>${fs.readFileSync("style.css")}</style><body><div id="root"></div><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`,
);
