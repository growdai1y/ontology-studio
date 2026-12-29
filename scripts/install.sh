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
for d in "$target/.agents" "$parent" "$dest" "$dest/SKILL.md" "$dest/ontology.jar" "$target/.claude" "$target/.claude/skills" "$claude" "$claude/SKILL.md"; do
  if [[ -L "$d" ]]; then echo "Refusing symlink: $d" >&2; exit 1; fi
done
if [[ -e "$claude" ]] && ! cmp -s "$wrapper" "$claude/SKILL.md" && [[ $(hash "$claude/SKILL.md") != "79540356fe65ab1ec82bfa9d68ad388228c6bb31a059819a53649b8f05394564" ]]; then
  verify "$claude/SKILL.md" "fdbc72354a979981ca1ec45133d01f14d741b3e9c5e85b4aa8fa5bbb6403b48c"
fi
mkdir -p "$parent"
tmp=$(mktemp -d "$parent/.onto.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
stage="$tmp/ontology-studio"
mkdir "$stage"
cp "$src/SKILL.md" "$src/ontology.jar" "$stage/"
if [[ -e "$dest" ]]; then
  if ! cmp -s "$stage/SKILL.md" "$dest/SKILL.md" || ! cmp -s "$stage/ontology.jar" "$dest/ontology.jar"; then
    # Only accept full, unmodified release pairs.
    if [[ $(hash "$dest/ontology.jar") == "17dfcb96d9572a80ab57cd5c871c16bac1b943d6012d2c4738997c4e9eab55b2" ]]; then
      verify "$dest/SKILL.md" "0a774bf5f3b6079effe6a2b38abcce8e4ebc9b097c9d9ddce799e0153a18f403"
    elif [[ $(hash "$dest/ontology.jar") == "fc3edc6e0a7462c7fbee6324f76d1cb5fde37183acd174433d220047092eeb0c" ]]; then
      verify "$dest/SKILL.md" "fc356b0556f3054022527bc1479d8a02df8a0998845c079c34ddc83cdf780476"
    elif [[ $(hash "$dest/ontology.jar") == "3d5adb03354ef7e70b2ff3094604cbd7784e2184eba1597427c23c094bcccc36" ]]; then
      verify "$dest/SKILL.md" "027dc61dad3f862b755d4a147e43b5c751b96ad10dc8bc8755eb4fe797fde121"
    elif [[ $(hash "$dest/ontology.jar") == "9dfe15470c158eddf061462fe853f58e3add44f2209821fca726d77e9584bf8d" ]]; then
      verify "$dest/SKILL.md" "d0abac65e07e98289c582eac9465136a10a64737f9eb8d326fb7ed082201c65d"
    elif [[ $(hash "$dest/ontology.jar") == "7bdffe0f65f5fcff5e47cc146c1e6e53d6733fa891065b3e8b0701e3eeef2476" ]]; then
      verify "$dest/SKILL.md" "b081302728a4d2147e32fd93681c149c336c7f4d263500661b90ada9da6e393e"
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
if [[ -d "$stage" ]] && ! cmp -s "$stage/ontology.jar" "$dest/ontology.jar"; then
  mv -f "$stage/ontology.jar" "$dest/ontology.jar"
  mv -f "$stage/SKILL.md" "$dest/SKILL.md"
fi
verify "$dest/ontology.jar" "$expected"
cmp "$src/SKILL.md" "$dest/SKILL.md"
if [[ ! -e "$claude" ]]; then
  mkdir -p "$target/.claude/skills"
  mkdir "$claude"
fi
if ! cmp -s "$wrapper" "$claude/SKILL.md"; then
  cp "$wrapper" "$tmp/claude.md"
  mv -f "$tmp/claude.md" "$claude/SKILL.md"
fi
cmp "$wrapper" "$claude/SKILL.md"
echo "Installed and verified: $dest and $claude"
