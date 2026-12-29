const { execFile } = require("node:child_process"),
  path = require("node:path");
let active = false;
const ai = require("./cli.cjs");
module.exports = async function (req, res) {
  const host = req.headers.host,
    kind = req.url.slice(11);
  function reply(code, value) {
    if (res.destroyed) return;
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(value));
  }
  if (
    req.method !== "POST" ||
    !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/octet-stream" ||
    !["pdf", "docx", "xlsx", "ai"].includes(kind)
  )
    return reply(403, { error: "로컬 요청 형식을 확인하세요." });
  if (active) return reply(409, { error: "이미 분석 중입니다." });
  active = true;
  const abort = new AbortController();
  res.once("close", () => abort.abort());
  try {
    const chunks = [];
    let n = 0;
    for await (const b of req) {
      n += b.length;
      if (n > 10 * 1024 * 1024) throw Error("파일당 최대 10 MiB입니다.");
      chunks.push(b);
    }
    const input = Buffer.concat(chunks);
    if (kind === "ai")
      return reply(
        200,
        await ai(
          input.toString("utf8"),
          AbortSignal.any([abort.signal, AbortSignal.timeout(185000)]),
        ),
      );
    const data = await new Promise((ok, fail) => {
      const child = execFile(
        "java",
        [
          "-Xmx384m",
          "-Dfile.encoding=UTF-8",
          "-cp",
          [".", "pdfbox.jar", "lib/*"].join(path.delimiter),
          "Documents",
          kind,
        ],
        {
          cwd: __dirname,
          signal: abort.signal,
          timeout: 35000,
          killSignal: "SIGKILL",
          maxBuffer: 6 * 1024 * 1024,
        },
        (err, out) =>
          err
            ? fail(
                Error(
                  "문서 분석 실패 · Java 17 이상과 문서 크기를 확인하세요.",
                ),
              )
            : ok(out),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });
    const value = JSON.parse(data);
    reply(value.error ? 422 : 200, value);
  } catch (e) {
    reply(422, {
      error:
        e.message === "fetch failed" ? "CLI 연결을 확인하세요." : e.message,
    });
  } finally {
    active = false;
  }
};
