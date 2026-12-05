#!/usr/bin/env bash
# Formats with Prettier each file the Edit and Write tools land, as Claude Code's hooks guide shows,
# and exits 0 in silence where it cannot, since an error after the write would only be noise.

IFS= read -r -d '' payload || true

# The written file's absolute path, read by node, which every checkout here has and jq is not.
file="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.on("data", (d) => (raw += d)).on("end", () => {
  try {
    const path = JSON.parse(raw).tool_input?.file_path;
    if (typeof path === "string") process.stdout.write(path);
  } catch {}
});
' 2>/dev/null)" || exit 0
[[ -n "$file" && -f "$file" ]] || exit 0

# The checkout holding the file, which an agent's worktree is; a file outside one, such as a scratch
# file, is left alone.
root="$(git -C "${file%[/\\]*}" rev-parse --show-toplevel 2>/dev/null)" || exit 0
[[ -f "${root}/.prettierrc.json" && -f "${root}/.prettierignore" ]] || exit 0

# Run from a frontend folder holding an install, the file's own checkout's or else this hook's, since
# Prettier resolves its plugins from where it runs and an agent's worktree may hold no install.
here="${BASH_SOURCE[0]%/*}"
[[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
frontend=""
for candidate in "${root}/fl_frontend" "${here}/../../fl_frontend"; do
  if [[ -f "${candidate}/node_modules/prettier/bin/prettier.cjs" ]]; then
    frontend="$candidate"
    break
  fi
done
[[ -n "$frontend" ]] || exit 0

# `--cache` with the strategy the gate's check uses, since a run without it deletes the cache that
# check reads.
(cd "$frontend" && node node_modules/prettier/bin/prettier.cjs --write --log-level silent --ignore-unknown \
  --cache --cache-strategy content --ignore-path "${root}/.prettierignore" "$file") </dev/null >/dev/null 2>&1
exit 0
