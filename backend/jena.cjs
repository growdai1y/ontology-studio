// Prepare the isolated SHACL classpath for a source build.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const target = path.join(__dirname, "jena.jar");
const hash = "f88a891ea9a8c7ad37d6c29d77c61f6548f3b9cd7fafdf891fe99000ed040d99";
let source = target;
if (!fs.existsSync(target)) {
  execFileSync(
    "mvn",
    [
      "org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy",
      "-Dartifact=org.apache.jena:jena-fuseki-server:5.4.0",
      "-DoutputDirectory=target",
    ],
    { cwd: __dirname, stdio: "inherit", shell: process.platform === "win32" },
  );
  source = path.join(__dirname, "target", "jena-fuseki-server-5.4.0.jar");
}
if (
  crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex") !==
  hash
)
  throw Error("Jena JAR checksum mismatch");
if (source !== target) fs.copyFileSync(source, target);
