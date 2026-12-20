#!/usr/bin/env bash
set -euo pipefail

REPO="${REPO:-sarfiaroui-oss/remotion}"
TITLE="${TITLE:-Standing Engineering Governance Guide (Verification, Security Controls & Tracker Safety)}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BODY_FILE="${SCRIPT_DIR}/standing-guide-issue.md"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required to inspect existing issues." >&2
  exit 1
fi

if [[ ! -f "${BODY_FILE}" ]]; then
  echo "Error: Standing guide body not found at ${BODY_FILE}" >&2
  exit 1
fi

echo "Checking for existing standing governance issue in ${REPO}..."
ISSUES_JSON="$(gh issue list \
  --repo "${REPO}" \
  --state open \
  --limit 100 \
  --json number,title)"

EXISTING_NUMBER="$(node -e "
const issues = JSON.parse(process.argv[1]);
const title = process.argv[2];
const match = Array.isArray(issues) ? issues.find((i) => i && i.title === title) : null;
if (match && match.number) console.log(match.number);
" "${ISSUES_JSON}" "${TITLE}")"

if [[ -n "${EXISTING_NUMBER}" ]]; then
  echo "Updating existing standing governance issue #${EXISTING_NUMBER} in ${REPO}..."
  gh issue edit "${EXISTING_NUMBER}" \
    --repo "${REPO}" \
    --title "${TITLE}" \
    --body-file "${BODY_FILE}" >/dev/null
  echo "Updated issue #${EXISTING_NUMBER} successfully."
else
  echo "Creating standing governance issue in ${REPO}..."
  ISSUE_URL="$(gh issue create \
    --repo "${REPO}" \
    --title "${TITLE}" \
    --body-file "${BODY_FILE}")"
  echo "Created standing governance issue: ${ISSUE_URL}"
fi
