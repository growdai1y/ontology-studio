#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
target=$(cd "${1:-.}" && pwd -P)
src="$root/.agents/skills/ontology"
parent="$target/.agents/skills"
dest="$parent/ontology"
hash() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}
verify() {
  [[ $(hash "$1") == "$2" ]] || { echo "SHA-256 mismatch: $1" >&2; exit 1; }
}
expected=$(awk '{print $1}' "$root/scripts/ontology.sha256")
verify "$src/ontology.jar" "$expected"
for d in "$target/.agents" "$parent" "$dest"; do
  if [[ -L "$d" ]]; then echo "Refusing symlink: $d" >&2; exit 1; fi
done
mkdir -p "$parent"
tmp=$(mktemp -d "$parent/.onto.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
stage="$tmp/ontology"
mkdir "$stage"
cp "$src/SKILL.md" "$src/ontology.jar" "$stage/"
if [[ -e "$dest" ]]; then
  if ! cmp -s "$stage/SKILL.md" "$dest/SKILL.md" || ! cmp -s "$stage/ontology.jar" "$dest/ontology.jar"; then
    echo "Existing skill differs. No files replaced: $dest" >&2; exit 1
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
"$java_cmd" -jar "$stage/ontology.jar" prepare "$tmp/check" "$root/examples/requirements.txt" "$root/examples/dictionary.csv"
[[ -s "$tmp/check/draft.ttl" ]] && grep -q 'C11' "$tmp/check/review.md" || exit 1
if [[ ! -e "$dest" ]]; then
  mv "$stage" "$dest"
elif [[ -d "$stage/runtime" ]]; then
  [[ ! -e "$dest/runtime" && ! -L "$dest/runtime" ]] || exit 1
  mv "$stage/runtime" "$dest/runtime"
fi
verify "$dest/ontology.jar" "$expected"
echo "Installed and verified: $dest"
