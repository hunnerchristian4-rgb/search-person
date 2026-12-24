#!/usr/bin/env bash
# search-person.sh — search a person's name across public historical archives.
#
# Queries the public-records-mcp server (JSON-RPC 2.0 over stdio) once per
# source: Library of Congress, DPLA, CourtListener, NARA, Smithsonian Open
# Access, Europeana, Chronicling America newspapers, Internet Archive,
# Wikipedia, FEC candidate/committee records, and the Federal Register.
# Each source is independent: a missing API key, a
# timeout, or an upstream error is reported for that source and the rest
# still run.
#
# Usage:
#   ./search-person.sh "Jane Doe"
#   ./search-person.sh --list-sources
#   ./search-person.sh --sources loc,nara,chronicling "Jane Doe"
#   ./search-person.sh --preset genealogy --exclude census "Jane Doe"
#   ./search-person.sh --pick "Jane Doe"   # interactive numbered menu
#   LIMIT=25 ./search-person.sh "Jane Doe"
#   ./search-person.sh --md-only|--pdf-only|--no-save [--out DIR] [--open] "Jane Doe"
#
# Reports auto-save to reports/<slug>-<YYYY-MM-DD>.md and .pdf unless
# --no-save (or single-format flag) is given.
#
# Configuration (environment, or a .env file next to this script):
#   MCP_BIN   Path to public-records-mcp's bin/public-records-mcp.js
#             (default: ~/OSS/public-records-mcp/bin/public-records-mcp.js)
#   LIMIT     Max results per source (default: 25; --all = 100, API cap)
#   API keys  DPLA_API_KEY, COURTLISTENER_TOKEN, NARA_API_KEY,
#             SMITHSONIAN_API_KEY, EUROPEANA_API_KEY, FEC_API_KEY
#             (LOC, Chronicling America, Internet Archive, Wikipedia,
#             Federal Register need no key)
#
# Privacy: this is for historical / genealogical research on public
# archives. Search by name only — never add dates of birth, addresses, or
# other personal identifiers to the query. See README.md.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Load .env (next to the script, or in the current directory) if present.
for env_file in "$SCRIPT_DIR/.env" "./.env"; do
  if [ -f "$env_file" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$env_file"
    set +a
    break
  fi
done

MCP_BIN="${MCP_BIN:-$HOME/OSS/public-records-mcp/bin/public-records-mcp.js}"
LIMIT="${LIMIT:-25}"

SAVE_MD=1; SAVE_PDF=1; SAVE_HTML=1; OUT_DIR="reports"; OPEN_FILE=0; EXACT_FLAG=0
SOURCES_CSV=""; EXCLUDE_CSV=""; PRESET=""; PICK=0
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --md-only) SAVE_PDF=0; SAVE_HTML=0 ;;
    --pdf-only) SAVE_MD=0; SAVE_HTML=0 ;;
    --html-only) SAVE_MD=0; SAVE_PDF=0 ;;
    --no-save) SAVE_MD=0; SAVE_PDF=0; SAVE_HTML=0 ;;
    --exact) EXACT_FLAG=1 ;;
    --out) shift; OUT_DIR="${1:-reports}" ;;
    --open) OPEN_FILE=1 ;;
    --all) LIMIT=100 ;;
    --limit) shift; LIMIT="${1:-25}" ;;
    --sources) shift; SOURCES_CSV="${1:-}" ;;
    --sources=*) SOURCES_CSV="${1#--sources=}" ;;
    --exclude) shift; EXCLUDE_CSV="${1:-}" ;;
    --exclude=*) EXCLUDE_CSV="${1#--exclude=}" ;;
    --preset) shift; PRESET="${1:-}" ;;
    --preset=*) PRESET="${1#--preset=}" ;;
    --pick) PICK=1 ;;
    --list-sources) node "$SCRIPT_DIR/sources.js" list; exit 0 ;;
    *) ARGS+=("$1") ;;
  esac
  shift
done
if [ ${#ARGS[@]} -lt 1 ] || [ -z "${ARGS[0]:-}" ]; then
  echo "Usage: $0 [--sources a,b] [--exclude a,b] [--preset historical|living|legal|genealogy|all] [--pick] [--list-sources] [--all] [--exact] [--limit N] [--md-only|--pdf-only|--html-only|--no-save] [--out DIR] [--open] \"Person Name\"" >&2
  exit 2
fi
NAME="${ARGS[*]}"

if ! command -v node >/dev/null 2>&1; then
  echo "error: node (>=18) is required but was not found in PATH." >&2
  exit 1
fi

if [ ! -f "$MCP_BIN" ]; then
  echo "error: public-records-mcp not found at: $MCP_BIN" >&2
  echo "Clone it or point MCP_BIN at bin/public-records-mcp.js:" >&2
  echo "  git clone https://github.com/hunnerchristian4-rgb/public-records-mcp ~/OSS/public-records-mcp" >&2
  echo "  MCP_BIN=/path/to/public-records-mcp/bin/public-records-mcp.js $0 \"$NAME\"" >&2
  exit 1
fi

# Source selection (sources.js registry: 18 sources, presets, picker).
if [ "$PICK" -eq 1 ]; then
  node "$SCRIPT_DIR/sources.js" list
  printf 'Pick sources (numbers, ranges, names, preset name, or "all"): '
  IFS= read -r PICK_INPUT || true
  SOURCES_CSV="$(node "$SCRIPT_DIR/sources.js" pick-parse "$PICK_INPUT")" || exit 2
fi
TMPD="$(mktemp -d)"; trap 'rm -rf "$TMPD"' EXIT
node "$SCRIPT_DIR/sources.js" resolve --name "$NAME" --limit "$LIMIT" \
  ${SOURCES_CSV:+--sources "$SOURCES_CSV"} ${EXCLUDE_CSV:+--exclude "$EXCLUDE_CSV"} \
  ${PRESET:+--preset "$PRESET"} \
  --requests-out "$TMPD/requests.jsonl" --tools-out "$TMPD/tools.json" \
  --synthetic-out "$TMPD/synthetic.jsonl" || exit 2
REQUESTS="$(cat "$TMPD/requests.jsonl")"
TOOLS_JSON="$(cat "$TMPD/tools.json")"
SYNTHETIC="$(cat "$TMPD/synthetic.jsonl")"

# Run the MCP server once; it answers in request order. A generous timeout
# keeps one slow archive from hanging the whole search (each tool also has
# its own upstream timeout inside the server).
RESPONSES=""
if command -v timeout >/dev/null 2>&1; then
  RESPONSES="$(printf '%s\n' "$REQUESTS" | timeout 300 node "$MCP_BIN" 2>/dev/null)"
else
  RESPONSES="$(printf '%s\n' "$REQUESTS" | node "$MCP_BIN" 2>/dev/null)"
fi

RESPONSES="$RESPONSES
$SYNTHETIC"
if [ -z "$(printf '%s' "$RESPONSES" | tr -d '[:space:]')" ]; then
  echo "error: public-records-mcp produced no output. Check MCP_BIN and your .env keys." >&2
  exit 1
fi

# Format responses into a clean PUBLIC RECORDS REPORT (deterministic,
# template-only — see format-report.js). Per-source errors don't fail
# the script; they are explained in plain English in the report.
REPORT="$(printf '%s\n' "$RESPONSES" | EXACT="$EXACT_FLAG" QUERY="$NAME" TOP="${TOP:-0}" \
  TOOLS_JSON="$TOOLS_JSON" node "$SCRIPT_DIR/format-report.js")"
printf '%s\n' "$REPORT"

if [ "$SAVE_MD" -eq 1 ] || [ "$SAVE_PDF" -eq 1 ] || [ "$SAVE_HTML" -eq 1 ]; then
  SLUG="$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')"
  STAMP="$(date +%F)"
  mkdir -p "$OUT_DIR"
  if [ "$SAVE_MD" -eq 1 ]; then
    MD_FILE="$OUT_DIR/$SLUG-$STAMP.md"
    printf '%s\n' "$RESPONSES" | FORMAT=md EXACT="$EXACT_FLAG" QUERY="$NAME" TOP="${TOP:-0}" \
      TOOLS_JSON="$TOOLS_JSON" node "$SCRIPT_DIR/format-report.js" > "$MD_FILE"
    echo "Saved: $MD_FILE"
  fi
  if [ "$SAVE_PDF" -eq 1 ]; then
    PDF_FILE="$OUT_DIR/$SLUG-$STAMP.pdf"
    printf '%s\n' "$RESPONSES" | FORMAT=pdf EXACT="$EXACT_FLAG" QUERY="$NAME" TOP="${TOP:-0}" \
      TOOLS_JSON="$TOOLS_JSON" node "$SCRIPT_DIR/format-report.js" | node "$SCRIPT_DIR/pdf-report.js" > "$PDF_FILE"
    echo "Saved: $PDF_FILE"
  fi
  if [ "$SAVE_HTML" -eq 1 ]; then
    HTML_FILE="$OUT_DIR/$SLUG-$STAMP.html"
    printf '%s\n' "$RESPONSES" | FORMAT=html EXACT="$EXACT_FLAG" QUERY="$NAME" TOP="${TOP:-0}" \
      TOOLS_JSON="$TOOLS_JSON" node "$SCRIPT_DIR/format-report.js" > "$HTML_FILE"
    echo "Saved: $HTML_FILE"
  fi
  if [ "$OPEN_FILE" -eq 1 ] && command -v open >/dev/null 2>&1; then
    open "${HTML_FILE:-${PDF_FILE:-$MD_FILE}}" 2>/dev/null || true
  fi
fi
