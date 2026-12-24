#!/usr/bin/env bash
# search-person.sh — search a person's name across public historical archives.
#
# Queries the public-records-mcp server (JSON-RPC 2.0 over stdio) once per
# source: Library of Congress, DPLA, CourtListener, NARA, Smithsonian Open
# Access, and Europeana. Each source is independent: a missing API key, a
# timeout, or an upstream error is reported for that source and the rest
# still run.
#
# Usage:
#   ./search-person.sh "Jane Doe"
#   LIMIT=25 ./search-person.sh "Jane Doe"
#
# Configuration (environment, or a .env file next to this script):
#   MCP_BIN   Path to public-records-mcp's bin/public-records-mcp.js
#             (default: ~/OSS/public-records-mcp/bin/public-records-mcp.js)
#   LIMIT     Max results per source (default: 10)
#   API keys  DPLA_API_KEY, COURTLISTENER_TOKEN, NARA_API_KEY,
#             SMITHSONIAN_API_KEY, EUROPEANA_API_KEY (LOC needs no key)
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
LIMIT="${LIMIT:-10}"

if [ $# -lt 1 ] || [ -z "${1:-}" ]; then
  echo "Usage: $0 \"Person Name\"" >&2
  exit 2
fi
NAME="$*"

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

# Tool name -> human label, in query order.
TOOLS=(
  "loc_search:Library of Congress"
  "dpla_search:DPLA (Digital Public Library of America)"
  "courtlistener_search:CourtListener"
  "nara_search:NARA (National Archives Catalog)"
  "smithsonian_search:Smithsonian Open Access"
  "europeana_search:Europeana"
)


# Build the JSON-RPC request stream with node so the name is escaped safely:
# initialize, notifications/initialized, then one tools/call per source.
REQUESTS="$(
  NAME="$NAME" LIMIT="$LIMIT" TOOLS_CSV="$(IFS=,; echo "${TOOLS[*]}")" node -e '
    const name = process.env.NAME;
    const limit = Number(process.env.LIMIT) || 10;
    const tools = process.env.TOOLS_CSV.split(",").map((t) => t.split(":")[0]);
    const lines = [
      { jsonrpc: "2.0", id: 0, method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {},
                  clientInfo: { name: "search-person", version: "0.1.0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      ...tools.map((tool, i) => ({
        jsonrpc: "2.0", id: i + 1, method: "tools/call",
        params: { name: tool, arguments: { query: name, limit } },
      })),
    ];
    process.stdout.write(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  '
)"

# Run the MCP server once; it answers in request order. A generous timeout
# keeps one slow archive from hanging the whole search (each tool also has
# its own upstream timeout inside the server).
RESPONSES=""
if command -v timeout >/dev/null 2>&1; then
  RESPONSES="$(printf '%s\n' "$REQUESTS" | timeout 180 node "$MCP_BIN" 2>/dev/null)"
else
  RESPONSES="$(printf '%s\n' "$REQUESTS" | node "$MCP_BIN" 2>/dev/null)"
fi

if [ -z "$RESPONSES" ]; then
  echo "error: public-records-mcp produced no output. Check MCP_BIN and your .env keys." >&2
  exit 1
fi

# Format responses into a clean PUBLIC RECORDS REPORT (deterministic,
# template-only — see format-report.js). Per-source errors don't fail
# the script; they are explained in plain English in the report.
printf '%s\n' "$RESPONSES" | QUERY="$NAME" TOP="${TOP:-5}" \
  TOOLS_CSV="$(IFS=,; echo "${TOOLS[*]}")" node "$SCRIPT_DIR/format-report.js"
