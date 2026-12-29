param([string]$Project = (Get-Location).Path)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root '.agents/skills/ontology'
$parent = Join-Path (Resolve-Path -LiteralPath $Project).Path '.agents/skills'
$dest = Join-Path $parent 'ontology'
function Assert-Hash($file, $sum) {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -ne $sum) {
        throw "SHA-256 mismatch: $file"
    }
}
$expected = ((Get-Content -LiteralPath "$PSScriptRoot/ontology.sha256") -split ' ')[0]
Assert-Hash "$src/ontology.jar" $expected
foreach ($dir in @((Split-Path $parent -Parent), $parent, $dest)) {
    if ((Test-Path -LiteralPath $dir) -and ((Get-Item -Force -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing link: $dir"
    }
}
[IO.Directory]::CreateDirectory($parent) | Out-Null
$tmp = Join-Path $parent ('.onto.' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $tmp 'ontology'
[IO.Directory]::CreateDirectory($stage) | Out-Null
try {
    foreach ($name in @('SKILL.md','ontology.jar')) {
        Copy-Item -LiteralPath "$src/$name" -Destination $stage
        if (Test-Path -LiteralPath $dest) {
            Assert-Hash "$dest/$name" (Get-FileHash -LiteralPath "$stage/$name").Hash
        }
    }
    $java = "$dest/runtime/bin/java.exe"
    if (!(Test-Path -LiteralPath $java)) {
        $java = (Get-Command java.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    }
    $version = ''
    if ($java) { $version = (& $java --version | Select-Object -First 1) }
    if ($version -notmatch '^(java|openjdk) 21(\.| |$)') {
        $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'aarch64' } else { 'x64' }
        $row = Get-Content -LiteralPath "$PSScriptRoot/runtimes.txt" | Where-Object { $_ -like "windows $arch *" }
        $fields = $row -split ' '
        Invoke-WebRequest -UseBasicParsing -Uri $fields[3] -OutFile "$tmp/jre.zip"
        Assert-Hash "$tmp/jre.zip" $fields[2]
        Expand-Archive -LiteralPath "$tmp/jre.zip" -DestinationPath "$tmp/unpacked"
        $jre = Get-ChildItem -LiteralPath "$tmp/unpacked" -Directory | Select-Object -First 1
        Move-Item -LiteralPath $jre.FullName -Destination "$stage/runtime"
        $java = "$stage/runtime/bin/java.exe"
    }
    & $java -jar "$stage/ontology.jar" prepare "$tmp/check" "$root/examples/requirements.txt" "$root/examples/dictionary.csv"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$tmp/check/draft.ttl") -or !(Select-String -LiteralPath "$tmp/check/review.md" -Pattern 'C11' -Quiet)) {
        throw 'Sample extraction failed'
    }
    if (!(Test-Path -LiteralPath $dest)) {
        Move-Item -LiteralPath $stage -Destination $dest
    } elseif (Test-Path -LiteralPath "$stage/runtime") {
        if (Test-Path -LiteralPath "$dest/runtime") { throw 'Existing runtime differs' }
        Move-Item -LiteralPath "$stage/runtime" -Destination "$dest/runtime"
    }
    Assert-Hash "$dest/ontology.jar" $expected
    Write-Output "Installed and verified: $dest"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}
