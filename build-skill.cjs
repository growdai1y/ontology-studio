const fs = require("fs"),
  dir = ".agents/skills/ontology-studio";
fs.mkdirSync(dir + "/lib", { recursive: true });
require("esbuild").buildSync({
  entryPoints: ["skill-entry.cjs"],
  platform: "node",
  bundle: true,
  outfile: dir + "/ontology.cjs",
  target: "node20",
});
fs.copyFileSync("backend/Documents.class", dir + "/Documents.class");
fs.copyFileSync("backend/pdfbox.jar", dir + "/lib/pdfbox.jar");
for (const jar of fs
  .readdirSync("backend/lib")
  .filter((v) => v.startsWith("jackson-")))
  fs.copyFileSync("backend/lib/" + jar, dir + "/lib/" + jar);
