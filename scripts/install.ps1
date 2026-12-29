param([string]$Project = (Get-Location).Path)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root '.agents/skills/ontology-studio'
$parent = Join-Path (Resolve-Path -LiteralPath $Project).Path '.agents/skills'
$dest = Join-Path $parent 'ontology-studio'
$claudeRoot = Join-Path (Resolve-Path -LiteralPath $Project).Path '.claude'
$claude = Join-Path $claudeRoot 'skills/ontology-studio'
$wrapper = Join-Path $root '.claude/skills/ontology-studio/SKILL.md'
function Assert-Hash($file, $sum) {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -ne $sum) {
        throw "SHA-256 mismatch: $file"
    }
}
$expected = ((Get-Content -LiteralPath "$PSScriptRoot/ontology.sha256") -split ' ')[0]
Assert-Hash "$src/ontology.jar" $expected
foreach ($dir in @((Split-Path $parent -Parent), $parent, $dest, "$dest/SKILL.md", "$dest/ontology.jar", $claudeRoot, "$claudeRoot/skills", $claude, "$claude/SKILL.md")) {
    if ((Test-Path -LiteralPath $dir) -and ((Get-Item -Force -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing link: $dir"
    }
}
$updateWrapper = $false
if (Test-Path -LiteralPath $claude) {
    if ((Get-FileHash -LiteralPath "$claude/SKILL.md").Hash -ne (Get-FileHash -LiteralPath $wrapper).Hash) {
        if ((Get-FileHash -LiteralPath "$claude/SKILL.md").Hash -ne "79540356fe65ab1ec82bfa9d68ad388228c6bb31a059819a53649b8f05394564") {
            Assert-Hash "$claude/SKILL.md" "fdbc72354a979981ca1ec45133d01f14d741b3e9c5e85b4aa8fa5bbb6403b48c"
        }
        $updateWrapper = $true
    }
}
[IO.Directory]::CreateDirectory($parent) | Out-Null
$tmp = Join-Path $parent ('.onto.' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $tmp 'ontology-studio'
[IO.Directory]::CreateDirectory($stage) | Out-Null
try {
    foreach ($name in @('SKILL.md','ontology.jar')) {
        Copy-Item -LiteralPath "$src/$name" -Destination $stage
    }
    $upgrade = $false
    if (Test-Path -LiteralPath $dest) {
        if (((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -ne $expected) -or
            ((Get-FileHash -LiteralPath "$dest/SKILL.md").Hash -ne (Get-FileHash -LiteralPath "$stage/SKILL.md").Hash)) {
            if ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "17dfcb96d9572a80ab57cd5c871c16bac1b943d6012d2c4738997c4e9eab55b2") {
                Assert-Hash "$dest/SKILL.md" "0a774bf5f3b6079effe6a2b38abcce8e4ebc9b097c9d9ddce799e0153a18f403"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "fc3edc6e0a7462c7fbee6324f76d1cb5fde37183acd174433d220047092eeb0c") {
                Assert-Hash "$dest/SKILL.md" "fc356b0556f3054022527bc1479d8a02df8a0998845c079c34ddc83cdf780476"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "3d5adb03354ef7e70b2ff3094604cbd7784e2184eba1597427c23c094bcccc36") {
                Assert-Hash "$dest/SKILL.md" "027dc61dad3f862b755d4a147e43b5c751b96ad10dc8bc8755eb4fe797fde121"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "9dfe15470c158eddf061462fe853f58e3add44f2209821fca726d77e9584bf8d") {
                Assert-Hash "$dest/SKILL.md" "d0abac65e07e98289c582eac9465136a10a64737f9eb8d326fb7ed082201c65d"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "7bdffe0f65f5fcff5e47cc146c1e6e53d6733fa891065b3e8b0701e3eeef2476") {
                Assert-Hash "$dest/SKILL.md" "b081302728a4d2147e32fd93681c149c336c7f4d263500661b90ada9da6e393e"
            } else {
                Assert-Hash "$dest/SKILL.md" "e5096d9d285b7283b7e4a96969c8409d10c6e0874b48648b4db69e2dda825a27"
                Assert-Hash "$dest/ontology.jar" "2b0970e4a1cc838d53411f21db28c2361d06cf1b4c8a2e4f252ffb411ad0be9d"
            }
            $upgrade = $true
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
    & $java -jar "$stage/ontology.jar" prepare "$tmp/check" --facts "$root/examples/ai-facts.json" "$root/examples/requirements.txt" "$root/examples/dictionary.csv"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$tmp/check/draft.ttl") -or !(Select-String -LiteralPath "$tmp/check/review.md" -Pattern 'C11' -Quiet)) {
        throw 'Sample extraction failed'
    }
    if (!(Test-Path -LiteralPath $dest)) {
        Move-Item -LiteralPath $stage -Destination $dest
    } elseif (Test-Path -LiteralPath "$stage/runtime") {
        if (Test-Path -LiteralPath "$dest/runtime") { throw 'Existing runtime differs' }
        Move-Item -LiteralPath "$stage/runtime" -Destination "$dest/runtime"
    }
    if ($upgrade) {
        foreach ($name in @('ontology.jar','SKILL.md')) {
            [IO.File]::Replace("$stage/$name", "$dest/$name", "$tmp/$name.bak")
        }
    }
    Assert-Hash "$dest/SKILL.md" (Get-FileHash -LiteralPath "$src/SKILL.md").Hash
    Assert-Hash "$dest/ontology.jar" $expected
    if (!(Test-Path -LiteralPath $claude)) {
        [IO.Directory]::CreateDirectory($claude) | Out-Null
        [IO.File]::Copy($wrapper, "$claude/SKILL.md", $false)
    } elseif ($updateWrapper) {
        [IO.File]::Copy($wrapper, "$tmp/claude.md", $false)
        [IO.File]::Replace("$tmp/claude.md", "$claude/SKILL.md", "$tmp/claude.bak")
    }
    Assert-Hash "$claude/SKILL.md" (Get-FileHash -LiteralPath $wrapper).Hash
    if (Test-Path -LiteralPath "$dest/runtime/bin/java.exe") { $java = "$dest/runtime/bin/java.exe" }
    $installed = & $java -jar "$dest/ontology.jar" --version
    if ($LASTEXITCODE -ne 0 -or $installed -ne "1.4.0") { throw "Unexpected installed version: $installed" }
    Write-Output "Ontology Studio $installed installed and verified: $dest and $claude"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}
