#!/usr/bin/env bash
set -euo pipefail

REPO="${REPO:-sarfiaroui-oss/remotion}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES_FILE="${SCRIPT_DIR}/main-rules.json"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required to parse ruleset responses." >&2
  exit 1
fi

if [[ ! -f "${RULES_FILE}" ]]; then
  echo "Error: Ruleset file not found at ${RULES_FILE}" >&2
  exit 1
fi

RULESET_NAME="$(node -e "const fs = require('node:fs'); console.log(JSON.parse(fs.readFileSync(process.argv[1], 'utf8')).name);" "${RULES_FILE}")"

echo "Checking existing rulesets on ${REPO} for '${RULESET_NAME}'..."
EXISTING_JSON="$(gh api -H "Accept: application/vnd.github+json" "repos/${REPO}/rulesets")"
EXISTING_ID="$(node -e "
const list = JSON.parse(process.argv[1]);
const targetName = process.argv[2];
const found = Array.isArray(list) ? list.find((r) => r && r.name === targetName) : null;
if (found && found.id) console.log(found.id);
" "${EXISTING_JSON}" "${RULESET_NAME}")"

if [[ -n "${EXISTING_ID}" ]]; then
  echo "Updating existing ruleset #${EXISTING_ID} ('${RULESET_NAME}') on ${REPO}..."
  gh api \
    --method PUT \
    -H "Accept: application/vnd.github+json" \
    "repos/${REPO}/rulesets/${EXISTING_ID}" \
    --input "${RULES_FILE}" >/dev/null
  echo "Updated ruleset #${EXISTING_ID} successfully."
else
  echo "Creating new ruleset '${RULESET_NAME}' on ${REPO}..."
  CREATED_ID="$(gh api \
    --method POST \
    -H "Accept: application/vnd.github+json" \
    "repos/${REPO}/rulesets" \
    --input "${RULES_FILE}" \
    --jq '.id')"
  echo "Created ruleset #${CREATED_ID} successfully."
fi
