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
$fuseki = "f88a891ea9a8c7ad37d6c29d77c61f6548f3b9cd7fafdf891fe99000ed040d99"
Assert-Hash "$src/fuseki.jar" $fuseki
foreach ($dir in @((Split-Path $parent -Parent), $parent, $dest, "$dest/SKILL.md", "$dest/ontology.jar", "$dest/fuseki.jar", $claudeRoot, "$claudeRoot/skills", $claude, "$claude/SKILL.md")) {
    if ((Test-Path -LiteralPath $dir) -and ((Get-Item -Force -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing link: $dir"
    }
}
if (Test-Path -LiteralPath "$dest/fuseki.jar") { Assert-Hash "$dest/fuseki.jar" $fuseki }
$wrapperHash = (Get-FileHash -LiteralPath $wrapper).Hash
$previousWrappers = @(
    "4ea35bd61d6c1ebb4213e3522286098a445e08e481ace21dd0581a67311bfa6b",
    "b4939979cf60f5e804842b2d33fda12e8260c978dbacff2c13f74b1ab2d4668b",
    "79540356fe65ab1ec82bfa9d68ad388228c6bb31a059819a53649b8f05394564",
    "fdbc72354a979981ca1ec45133d01f14d741b3e9c5e85b4aa8fa5bbb6403b48c"
)
$updateWrapper = $false
if (Test-Path -LiteralPath $claude) {
    $installedWrapper = (Get-FileHash -LiteralPath "$claude/SKILL.md").Hash
    if ($installedWrapper -ne $wrapperHash) {
        if ($installedWrapper -notin $previousWrappers) {
            throw "Refusing to overwrite modified Claude skill: $claude/SKILL.md"
        }
        $updateWrapper = $true
    }
}
[IO.Directory]::CreateDirectory($parent) | Out-Null
$tmp = Join-Path $parent ('.onto.' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $tmp 'ontology-studio'
[IO.Directory]::CreateDirectory($stage) | Out-Null
try {
    foreach ($name in @('SKILL.md','ontology.jar','fuseki.jar')) {
        Copy-Item -LiteralPath "$src/$name" -Destination $stage
    }
    $upgrade = $false
    if (Test-Path -LiteralPath $dest) {
        if (((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -ne $expected) -or
            ((Get-FileHash -LiteralPath "$dest/SKILL.md").Hash -ne (Get-FileHash -LiteralPath "$stage/SKILL.md").Hash)) {
            if ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "e4745e4cd53b9c3da7ba09f07d66d7462ca3d1295106e39aef1f39fa5d77b563") {
                Assert-Hash "$dest/SKILL.md" "34ef28049dc0aaf211401349e868b8065f96192480b9778c24e97b5462ab685a"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "f5a664ce84267070ed35828ce94b2bb897dc8a4f8b06614c46cfc445d58d82c6") {
                Assert-Hash "$dest/SKILL.md" "d2278a15b038f215d8a06c292ca0512bd07d894ca8ae78db3b3387c1fd2c9bcc"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "17dfcb96d9572a80ab57cd5c871c16bac1b943d6012d2c4738997c4e9eab55b2") {
                Assert-Hash "$dest/SKILL.md" "0a774bf5f3b6079effe6a2b38abcce8e4ebc9b097c9d9ddce799e0153a18f403"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "fc3edc6e0a7462c7fbee6324f76d1cb5fde37183acd174433d220047092eeb0c") {
                Assert-Hash "$dest/SKILL.md" "fc356b0556f3054022527bc1479d8a02df8a0998845c079c34ddc83cdf780476"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "3d5adb03354ef7e70b2ff3094604cbd7784e2184eba1597427c23c094bcccc36") {
                Assert-Hash "$dest/SKILL.md" "027dc61dad3f862b755d4a147e43b5c751b96ad10dc8bc8755eb4fe797fde121"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "9dfe15470c158eddf061462fe853f58e3add44f2209821fca726d77e9584bf8d") {
                Assert-Hash "$dest/SKILL.md" "d0abac65e07e98289c582eac9465136a10a64737f9eb8d326fb7ed082201c65d"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "7bdffe0f65f5fcff5e47cc146c1e6e53d6733fa891065b3e8b0701e3eeef2476") {
                Assert-Hash "$dest/SKILL.md" "b081302728a4d2147e32fd93681c149c336c7f4d263500661b90ada9da6e393e"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "574deafe4660a7de57b62c71122537ea8d023d64eebe0a339e34215ff87e1263") {
                Assert-Hash "$dest/SKILL.md" "6c169e0c366e75e92546024e16f307854d8a0b7d658550b13999dffa623637d4"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "93b274e82bda17d29885c25dac3dfa496fadbec1f789e578e34b2b0dc4544bff") {
                Assert-Hash "$dest/SKILL.md" "834c1aed6c661dc6682a0b88043f4449d97c5235a20b38767ec5e5378a1ebd74"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "5a42403004201e2adc6bf3f246e4fe28db042b1f9fc3d468cd3db5b0a6711792") {
                Assert-Hash "$dest/SKILL.md" "1a6c041fbca57e3a85c01e3286f0a21b3c897f9e659bbf0fd6f093123385b097"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "a13021a22dfb0a54983be5fd7ff0491f7849ed4e0434bbc314216ebb787b2379") {
                Assert-Hash "$dest/SKILL.md" "75fe6c53ac291a42ad364c3cb0f3b1a90a748492d14f5aadbfa4e852a24e9d8f"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "1c523555e9d4dd16edb2c143bab44869e09ef919caed6ed4c2b119b0f6be7a2e") {
                Assert-Hash "$dest/SKILL.md" "217f18d177cb8b7a803ba50ef25ac54d9f2286353ee9b3df7efc428573f60c0a"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "354243fb068cd04f450b879c3308635a1cd29a19d1d8b6eea9d657b2771c707f") {
                Assert-Hash "$dest/SKILL.md" "38fd989b0aca5dca5683d7deca5fe151818cc4aa3ac8b77ba7fef0da8d4d5442"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "aaf4235138788a232552a352f99ab18e43fda7a3f22496f5346311da8e486a07") {
                Assert-Hash "$dest/SKILL.md" "4b8f3576e101f1067259600246c55da6700d4aa3e1cc9b3f4d6b4caeb76661a3"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -eq "40cdf4b5e0b9e03dce668a03a1596580192d4d4e130e31aa223d08ed95a9b9be") {
                Assert-Hash "$dest/SKILL.md" "62eb21c2f5c3ed81e7b249b95a43b97ed6749e9ba62cd7cab3742609512a9b90"
            } elseif ((Get-FileHash -LiteralPath "$dest/ontology.jar").Hash -in @("0b5eda05b721f6c48e1bd4bcf6d8d221f665cd86ac487a9c226580cc0157316a","64e2cca0ffc864b2eedc217dcb608ba430b48444adde4c6933e8b7441cb5efc1")) {
                Assert-Hash "$dest/SKILL.md" "2a7366ee75a432330c14bfdc61809b0b7f8a41a6d25470e829adabf1e6606959"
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
    if (!(Test-Path -LiteralPath "$dest/fuseki.jar")) {
        Move-Item -LiteralPath "$stage/fuseki.jar" -Destination "$dest/fuseki.jar"
    }
    Assert-Hash "$dest/fuseki.jar" $fuseki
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
        Assert-Hash "$claude/SKILL.md" $installedWrapper
        [IO.File]::Replace("$tmp/claude.md", "$claude/SKILL.md", "$tmp/claude.bak")
    }
    Assert-Hash "$claude/SKILL.md" (Get-FileHash -LiteralPath $wrapper).Hash
    if (Test-Path -LiteralPath "$dest/runtime/bin/java.exe") { $java = "$dest/runtime/bin/java.exe" }
    $installed = & $java -jar "$dest/ontology.jar" --version
    if ($LASTEXITCODE -ne 0 -or $installed -ne "1.6.2") { throw "Unexpected installed version: $installed" }
    Write-Output "Ontology Studio $installed installed and verified: $dest and $claude"
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}
