#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
target=$(cd "${1:-.}" && pwd -P)
src="$root/.agents/skills/ontology-studio"
parent="$target/.agents/skills"
dest="$parent/ontology-studio"
claude="$target/.claude/skills/ontology-studio"
wrapper="$root/.claude/skills/ontology-studio/SKILL.md"
hash() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}
verify() {
  [[ $(hash "$1") == "$2" ]] || { echo "SHA-256 mismatch: $1" >&2; exit 1; }
}
expected=$(awk '{print $1}' "$root/scripts/ontology.sha256")
verify "$src/ontology.jar" "$expected"
fuseki=f88a891ea9a8c7ad37d6c29d77c61f6548f3b9cd7fafdf891fe99000ed040d99
verify "$src/fuseki.jar" "$fuseki"
for d in "$target/.agents" "$parent" "$dest" "$dest/SKILL.md" "$dest/ontology.jar" "$dest/fuseki.jar" "$target/.claude" "$target/.claude/skills" "$claude" "$claude/SKILL.md"; do
  if [[ -L "$d" ]]; then echo "Refusing symlink: $d" >&2; exit 1; fi
done
check_wrapper() {
  [[ -f "$wrapper" ]] || { echo "Missing Claude skill: $wrapper" >&2; exit 1; }
  if [[ -e "$claude" ]]; then
    [[ -f "$claude/SKILL.md" && ! -L "$claude/SKILL.md" ]] || { echo "Invalid Claude skill: $claude" >&2; exit 1; }
    if ! cmp -s "$wrapper" "$claude/SKILL.md"; then
      case $(hash "$claude/SKILL.md") in
        4ea35bd61d6c1ebb4213e3522286098a445e08e481ace21dd0581a67311bfa6b|b4939979cf60f5e804842b2d33fda12e8260c978dbacff2c13f74b1ab2d4668b|79540356fe65ab1ec82bfa9d68ad388228c6bb31a059819a53649b8f05394564|fdbc72354a979981ca1ec45133d01f14d741b3e9c5e85b4aa8fa5bbb6403b48c) ;;
        *) echo "Refusing to overwrite modified Claude skill: $claude/SKILL.md" >&2; exit 1 ;;
      esac
    fi
  fi
}
check_wrapper
mkdir -p "$parent"
tmp=$(mktemp -d "$parent/.onto.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
stage="$tmp/ontology-studio"
mkdir "$stage"
cp "$src/SKILL.md" "$src/ontology.jar" "$src/fuseki.jar" "$stage/"
if [[ -e "$dest/fuseki.jar" ]]; then verify "$dest/fuseki.jar" "$fuseki"; fi
if [[ -e "$dest" ]]; then
  if ! cmp -s "$stage/SKILL.md" "$dest/SKILL.md" || ! cmp -s "$stage/ontology.jar" "$dest/ontology.jar"; then
    # Only accept full, unmodified release pairs.
    if [[ $(hash "$dest/ontology.jar") == "e4745e4cd53b9c3da7ba09f07d66d7462ca3d1295106e39aef1f39fa5d77b563" ]]; then
      verify "$dest/SKILL.md" "34ef28049dc0aaf211401349e868b8065f96192480b9778c24e97b5462ab685a"
    elif [[ $(hash "$dest/ontology.jar") == "f5a664ce84267070ed35828ce94b2bb897dc8a4f8b06614c46cfc445d58d82c6" ]]; then
      verify "$dest/SKILL.md" "d2278a15b038f215d8a06c292ca0512bd07d894ca8ae78db3b3387c1fd2c9bcc"
    elif [[ $(hash "$dest/ontology.jar") == "17dfcb96d9572a80ab57cd5c871c16bac1b943d6012d2c4738997c4e9eab55b2" ]]; then
      verify "$dest/SKILL.md" "0a774bf5f3b6079effe6a2b38abcce8e4ebc9b097c9d9ddce799e0153a18f403"
    elif [[ $(hash "$dest/ontology.jar") == "fc3edc6e0a7462c7fbee6324f76d1cb5fde37183acd174433d220047092eeb0c" ]]; then
      verify "$dest/SKILL.md" "fc356b0556f3054022527bc1479d8a02df8a0998845c079c34ddc83cdf780476"
    elif [[ $(hash "$dest/ontology.jar") == "3d5adb03354ef7e70b2ff3094604cbd7784e2184eba1597427c23c094bcccc36" ]]; then
      verify "$dest/SKILL.md" "027dc61dad3f862b755d4a147e43b5c751b96ad10dc8bc8755eb4fe797fde121"
    elif [[ $(hash "$dest/ontology.jar") == "9dfe15470c158eddf061462fe853f58e3add44f2209821fca726d77e9584bf8d" ]]; then
      verify "$dest/SKILL.md" "d0abac65e07e98289c582eac9465136a10a64737f9eb8d326fb7ed082201c65d"
    elif [[ $(hash "$dest/ontology.jar") == "7bdffe0f65f5fcff5e47cc146c1e6e53d6733fa891065b3e8b0701e3eeef2476" ]]; then
      verify "$dest/SKILL.md" "b081302728a4d2147e32fd93681c149c336c7f4d263500661b90ada9da6e393e"
    elif [[ $(hash "$dest/ontology.jar") == "574deafe4660a7de57b62c71122537ea8d023d64eebe0a339e34215ff87e1263" ]]; then
      verify "$dest/SKILL.md" "6c169e0c366e75e92546024e16f307854d8a0b7d658550b13999dffa623637d4"
    elif [[ $(hash "$dest/ontology.jar") == "93b274e82bda17d29885c25dac3dfa496fadbec1f789e578e34b2b0dc4544bff" ]]; then
      verify "$dest/SKILL.md" "834c1aed6c661dc6682a0b88043f4449d97c5235a20b38767ec5e5378a1ebd74"
    elif [[ $(hash "$dest/ontology.jar") == "5a42403004201e2adc6bf3f246e4fe28db042b1f9fc3d468cd3db5b0a6711792" ]]; then
      verify "$dest/SKILL.md" "1a6c041fbca57e3a85c01e3286f0a21b3c897f9e659bbf0fd6f093123385b097"
    elif [[ $(hash "$dest/ontology.jar") == "a13021a22dfb0a54983be5fd7ff0491f7849ed4e0434bbc314216ebb787b2379" ]]; then
      verify "$dest/SKILL.md" "75fe6c53ac291a42ad364c3cb0f3b1a90a748492d14f5aadbfa4e852a24e9d8f"
    elif [[ $(hash "$dest/ontology.jar") == "1c523555e9d4dd16edb2c143bab44869e09ef919caed6ed4c2b119b0f6be7a2e" ]]; then
      verify "$dest/SKILL.md" "217f18d177cb8b7a803ba50ef25ac54d9f2286353ee9b3df7efc428573f60c0a"
    elif [[ $(hash "$dest/ontology.jar") == "354243fb068cd04f450b879c3308635a1cd29a19d1d8b6eea9d657b2771c707f" ]]; then
      verify "$dest/SKILL.md" "38fd989b0aca5dca5683d7deca5fe151818cc4aa3ac8b77ba7fef0da8d4d5442"
    elif [[ $(hash "$dest/ontology.jar") == "aaf4235138788a232552a352f99ab18e43fda7a3f22496f5346311da8e486a07" ]]; then
      verify "$dest/SKILL.md" "4b8f3576e101f1067259600246c55da6700d4aa3e1cc9b3f4d6b4caeb76661a3"
    elif [[ $(hash "$dest/ontology.jar") == "40cdf4b5e0b9e03dce668a03a1596580192d4d4e130e31aa223d08ed95a9b9be" ]]; then
      verify "$dest/SKILL.md" "62eb21c2f5c3ed81e7b249b95a43b97ed6749e9ba62cd7cab3742609512a9b90"
    elif [[ $(hash "$dest/ontology.jar") == "0b5eda05b721f6c48e1bd4bcf6d8d221f665cd86ac487a9c226580cc0157316a" || $(hash "$dest/ontology.jar") == "64e2cca0ffc864b2eedc217dcb608ba430b48444adde4c6933e8b7441cb5efc1" ]]; then
      verify "$dest/SKILL.md" "2a7366ee75a432330c14bfdc61809b0b7f8a41a6d25470e829adabf1e6606959"
    else
      verify "$dest/SKILL.md" "e5096d9d285b7283b7e4a96969c8409d10c6e0874b48648b4db69e2dda825a27"
      verify "$dest/ontology.jar" "2b0970e4a1cc838d53411f21db28c2361d06cf1b4c8a2e4f252ffb411ad0be9d"
    fi
  fi
fi
java_cmd=java
if [[ -x "$dest/runtime/bin/java" ]]; then java_cmd="$dest/runtime/bin/java"; fi
version=$("$java_cmd" -version 2>&1 || true)
if ! grep -Eq 'version "21([."]|$)' <<<"$version"; then
  case $(uname -s) in Linux) os=linux;; Darwin) os=mac;; *) exit 2;; esac
  case $(uname -m) in arm64|aarch64) arch=aarch64;; x86_64|amd64) arch=x64;; *) exit 2;; esac
  read -r sum url < <(awk -v o="$os" -v a="$arch" '$1==o && $2==a {print $3,$4}' "$root/scripts/runtimes.txt")
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 "$url" -o "$tmp/java.tar.gz"
  verify "$tmp/java.tar.gz" "$sum"
  mkdir "$tmp/unpacked"
  tar -xzf "$tmp/java.tar.gz" -C "$tmp/unpacked"
  home=$(find "$tmp/unpacked" -type f -path '*/bin/java' -print -quit)
  [[ -n "$home" ]]
  mv "${home%/bin/java}" "$stage/runtime"
  java_cmd="$stage/runtime/bin/java"
fi
"$java_cmd" -jar "$stage/ontology.jar" prepare "$tmp/check" --facts "$root/examples/ai-facts.json" "$root/examples/requirements.txt" "$root/examples/dictionary.csv"
[[ -s "$tmp/check/draft.ttl" ]] && grep -q 'C11' "$tmp/check/review.md" || exit 1
if [[ ! -e "$dest" ]]; then
  mv "$stage" "$dest"
elif [[ -d "$stage/runtime" ]]; then
  [[ ! -e "$dest/runtime" && ! -L "$dest/runtime" ]] || exit 1
  mv "$stage/runtime" "$dest/runtime"
fi
if [[ ! -e "$dest/fuseki.jar" ]]; then mv "$stage/fuseki.jar" "$dest/fuseki.jar"; fi
verify "$dest/fuseki.jar" "$fuseki"
if [[ -d "$stage" ]] && ! cmp -s "$stage/ontology.jar" "$dest/ontology.jar"; then
  mv -f "$stage/ontology.jar" "$dest/ontology.jar"
  mv -f "$stage/SKILL.md" "$dest/SKILL.md"
fi
verify "$dest/ontology.jar" "$expected"
cmp "$src/SKILL.md" "$dest/SKILL.md"
check_wrapper
if [[ ! -e "$claude" ]]; then
  mkdir -p "$target/.claude/skills"
  mkdir "$claude"
fi
if ! cmp -s "$wrapper" "$claude/SKILL.md"; then
  cp "$wrapper" "$tmp/claude.md"
  mv -f "$tmp/claude.md" "$claude/SKILL.md"
fi
cmp "$wrapper" "$claude/SKILL.md"
if [[ -x "$dest/runtime/bin/java" ]]; then java_cmd="$dest/runtime/bin/java"; fi
installed=$("$java_cmd" -jar "$dest/ontology.jar" --version)
[[ "$installed" == "1.6.2" ]] || { echo "Unexpected installed version: $installed" >&2; exit 1; }
echo "Ontology Studio $installed installed and verified: $dest and $claude"
