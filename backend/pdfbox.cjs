// Prepare the isolated PDFBox classpath for a source build.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const target = path.join(__dirname, "pdfbox.jar");
const hash = "28948291a7d6addb91a158292f2e9348d2143720e25a9c87c91bbdd4b088475f";
let source = target;
if (!fs.existsSync(target)) {
  execFileSync(
    "mvn",
    [
      "org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy",
      "-Dartifact=org.apache.pdfbox:pdfbox-app:3.0.6",
      "-DoutputDirectory=target",
    ],
    { cwd: __dirname, stdio: "inherit", shell: process.platform === "win32" },
  );
  source = path.join(__dirname, "target", "pdfbox-app-3.0.6.jar");
}
if (
  crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex") !==
  hash
)
  throw Error("Jena JAR checksum mismatch");
if (source !== target) fs.copyFileSync(source, target);
