#!/usr/bin/env node
// npx entry point: resolve public-records-mcp, then hand off to search-person.sh.
const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { homedir } = require("node:os");

const root = join(__dirname, "..");
const candidates = [
  process.env.MCP_BIN,
  join(root, "node_modules/public-records-mcp/bin/public-records-mcp.js"), // npx / npm install
  join(root, "../public-records-mcp/bin/public-records-mcp.js"),           // sibling clone
  join(homedir(), "OSS/public-records-mcp/bin/public-records-mcp.js"),     // legacy default
].filter(Boolean);
const mcpBin = candidates.find((p) => existsSync(p));
if (!mcpBin) {
  console.error("error: public-records-mcp not found. Install it (npm i public-records-mcp),");
  console.error("clone it next to this repo, or set MCP_BIN=/path/to/bin/public-records-mcp.js");
  process.exit(1);
}
const child = spawn("bash", [join(root, "search-person.sh"), ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, MCP_BIN: mcpBin },
});
child.on("error", (e) => { console.error(`error: failed to launch search-person.sh: ${e.message}`); process.exit(1); });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 1));
