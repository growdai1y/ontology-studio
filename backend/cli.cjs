const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  { execFile } = require("node:child_process");
const scope = ["row", "kind", "subject", "name", "object"];
const resources = path.join(__dirname, "../java/launcher/src/main/resources");
const schema = require(path.join(resources, "codex-schema.json"));
const system = require("node:fs").readFileSync(
  path.join(resources, "codex-prompt.txt"),
  "utf8",
);
function run(bin, args, cwd, input, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      {
        cwd,
        signal,
        windowsHide: true,
        timeout: 180000,
        maxBuffer: 2 * 1024 * 1024,
        killSignal: "SIGKILL",
      },
      (err, out, stderr) => {
        if (err) {
          const code =
            err.code === "ENOENT"
              ? "실행 파일을 찾지 못했습니다. PATH를 확인하세요."
              : err.killed
                ? "응답 제한 시간 초과"
                : /login|sign in|authenticat|401|not logged|access token/i.test(
                      stderr + out,
                    )
                  ? "CLI 로그인이 필요합니다."
                  : "CLI 실행 실패 · 버전, 로그인 및 네트워크를 확인하세요.";
          reject(Error(code));
          return;
        }
        resolve(out);
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
async function ai(input, signal) {
  const { provider, records } = JSON.parse(input);
  if (
    !["codex", "claude"].includes(provider) ||
    !Array.isArray(records) ||
    !records.length ||
    records.length > 300 ||
    input.length > 100000 ||
    records.some((v) => typeof v !== "string" || v.length > 50000)
  )
    throw Error("AI 분석 요청 범위를 확인하세요.");
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "onto-cli-"));
  const data = JSON.stringify(records.map((text, row) => ({ row, text })));
  try {
    let result;
    if (provider === "codex") {
      const spec = path.join(cwd, "schema.json");
      await fs.writeFile(spec, JSON.stringify(schema));
      const out = await run(
        process.env.ONTO_CODEX_BIN || "codex",
        [
          "exec",
          "--skip-git-repo-check",
          "--ephemeral",
          "--ignore-user-config",
          "--sandbox",
          "read-only",
          "-c",
          'web_search="disabled"',
          "-c",
          "features.shell_tool=false",
          "-c",
          "features.apps=false",
          "-c",
          "features.multi_agent=false",
          "--output-schema",
          spec,
          "--color",
          "never",
          "-",
        ],
        cwd,
        system + "\n" + data,
        signal,
      );
      result = JSON.parse(out);
    } else {
      const out = await run(
        process.env.ONTO_CLAUDE_BIN || "claude",
        [
          "-p",
          "--tools",
          "",
          "--strict-mcp-config",
          "--mcp-config",
          '{"mcpServers":{}}',
          "--setting-sources",
          "",
          "--disable-slash-commands",
          "--no-session-persistence",
          "--output-format",
          "json",
          "--json-schema",
          JSON.stringify(schema),
          "--system-prompt",
          system,
        ],
        cwd,
        data,
        signal,
      );
      const parsed = JSON.parse(out);
      if (parsed.is_error)
        throw Error("Claude CLI 인증 또는 사용량을 확인하세요.");
      result = parsed.structured_output || JSON.parse(parsed.result);
    }
    if (
      !Array.isArray(result?.facts) ||
      result.facts.length > 500 ||
      result.facts.some(
        (v) =>
          !v ||
          !Number.isInteger(v.row) ||
          v.row < 0 ||
          v.row >= records.length ||
          !schema.properties.facts.items.properties.kind.enum.includes(
            v.kind,
          ) ||
          !scope
            .slice(2)
            .every((k) => typeof v[k] === "string" && v[k].length <= 96),
      )
    )
      throw Error("AI 후보의 구조가 올바르지 않습니다.");
    return { facts: result.facts, kg: result.kg };
  } catch (e) {
    throw Error(
      provider +
        " · " +
        (e instanceof SyntaxError
          ? "응답을 JSON으로 해석하지 못했습니다."
          : e.message),
    );
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}
module.exports = ai;
