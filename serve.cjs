const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
function serve(port = 8080) {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/files/"))
      return require("./backend/documents.cjs")(req, res);
    if (["/api/reason", "/api/explain", "/api/validate"].includes(req.url))
      return (
        fs.existsSync(path.join(__dirname, "backend/runtime.cjs"))
          ? require("./backend/runtime.cjs")
          : require("./backend/api.cjs")
      )(req, res);
    if (!["/", "/index.html"].includes(req.url) || req.method !== "GET") {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
    });
    fs.createReadStream(path.join(__dirname, "index.html")).pipe(res);
  });
  return server.listen(port, "127.0.0.1");
}
module.exports = serve;
if (require.main === module)
  serve().on("listening", () => console.log("http://127.0.0.1:8080/"));
