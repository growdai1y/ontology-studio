const ai = require("./backend/cli.cjs");
ai(
  JSON.stringify({
    provider: process.argv[2] || "codex",
    records: ["도서관은 회원증을 발급한다."],
  }),
  AbortSignal.timeout(90000),
)
  .then(console.log)
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
