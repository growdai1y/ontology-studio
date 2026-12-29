const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path");
const jars = fs
  .readdirSync(path.join(__dirname, "lib"))
  .filter((f) => f.endsWith(".jar"))
  .map((f) => path.join("lib", f));
execFileSync(
  "java",
  [
    "-m",
    "jdk.compiler/com.sun.tools.javac.Main",
    "-proc:none",
    "-encoding",
    "UTF-8",
    "-source",
    "17",
    "-target",
    "17",
    "-cp",
    [...jars, "jena.jar", "pdfbox.jar"].join(path.delimiter),
    "Reason.java",
    "Validate.java",
    "Documents.java",
  ],
  { cwd: __dirname, stdio: "inherit" },
);
