"""Run after npm run build and mvn -f java/pom.xml install."""
import hashlib
import subprocess
import shutil
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

repo = Path(__file__).resolve().parents[1]
release = repo / "release"
release.mkdir(exist_ok=True)
skill = Path(".agents/skills/ontology-studio")
fuseki = repo / skill / "fuseki.jar"
jar = repo / "java/launcher/target/ontology.jar"
if hashlib.sha256(fuseki.read_bytes()).hexdigest() != "f88a891ea9a8c7ad37d6c29d77c61f6548f3b9cd7fafdf891fe99000ed040d99":
    raise ValueError("Unexpected Fuseki version")
with ZipFile(jar) as app:
    app.getinfo("BOOT-INF/classes/validation/Probe.class")
    app.getinfo("BOOT-INF/classes/studio/onto/cli/LocalValidation.class")
    if app.read("BOOT-INF/classes/editor.html.gz") != (repo/"java/launcher/src/main/resources/editor.html.gz").read_bytes():
        raise ValueError("Rebuild the launcher with the current UI")
version = subprocess.check_output(["java","-jar",str(jar),"--version"],text=True).strip()
if version != "1.6.2":
    raise ValueError(f"Unexpected Studio version {version}")
shutil.copyfile(jar, repo/skill/"ontology.jar")
(repo/"scripts/ontology.sha256").write_bytes(
    f"{hashlib.sha256(jar.read_bytes()).hexdigest()}  {skill.as_posix()}/ontology.jar\n".encode()
)
folder = "Ontology-Studio-1.6.2-local/"
with ZipFile(release/(folder[:-1]+".zip"),"w",ZIP_DEFLATED) as out:
    for name in ("Install-Windows.cmd","START-HERE.md","scripts/install.sh","scripts/install.ps1",
                 "scripts/ontology.sha256","scripts/runtimes.txt","local-validation/GUIDE.md",
                 ".claude/skills/ontology-studio/SKILL.md",skill/"ontology.jar",
                 skill/"SKILL.md",skill/"fuseki.jar","examples/ai-facts.json",
                 "examples/dictionary.csv","examples/requirements.txt"):
        out.write(repo/name,folder+Path(name).as_posix())
    guide=(repo/"local-validation/README.md").read_text(encoding="utf8")
    out.writestr(folder+"README.md",guide.replace("](GUIDE.md)","](local-validation/GUIDE.md)"))
    out.write(repo/"local-validation/Apache-2.0.txt",folder+"licenses/Apache-2.0.txt")
    with ZipFile(fuseki) as server:
        out.writestr(folder+"licenses/fuseki-NOTICE.txt",server.read("META-INF/NOTICE"))
    # Only ship the published examples and licensing notices, never local review files.
    with ZipFile(repo/"distributions/Ontology-Studio-1.4.0.zip") as original:
        for item in original.namelist():
            name=item.split("/",1)[1]
            if name.startswith(("examples/cafe-review/","examples/practice/","examples/vip/")):
                out.write(repo/name,folder+name)
            elif name.startswith("licenses/"):
                out.writestr(folder+name,original.read(item))
with ZipFile(release/"ontology-deploy.zip","w",ZIP_DEFLATED) as out:
    for name in ("SKILL.md","deploy.py","requirements.txt"):
        out.write(repo/"ontology-deploy"/name,"ontology-deploy/"+name)
with ZipFile(release/"ontology-ingest.zip","w",ZIP_DEFLATED) as out:
    for name in ("SKILL.md","ingest.py","requirements.txt"):
        out.write(repo/"ontology-ingest"/name,"ontology-ingest/"+name)
for path in (release/(folder[:-1]+".zip"),release/"ontology-deploy.zip",release/"ontology-ingest.zip"):
    print(hashlib.sha256(path.read_bytes()).hexdigest(),path)
