# Good first issues — search-person

New here? `./search-person.sh --list-sources` and `node test-sources.js` need no keys. Demo name is Frederick Douglass — keep it that way in examples (historical figure, no living-person data).

Copy any draft below into a new GitHub issue (title, body, labels). Each is scoped to one sitting, needs no API key unless noted, and has an acceptance check. Comment on the issue before starting so two people don't build the same thing.

---

## 1. Add a `--json` output mode for piping into other tools

**Labels:** `good first issue`, `enhancement`

**Body:**

Reports are HTML/PDF/Markdown for humans. Add `--json` that prints the scored results (source, title, date, URL, match label) as one JSON document to stdout and skips file saving. Reuse the scoring in `format-report.js`; don't fork the logic.

**Acceptance:** `node bin/search-person.js --json --no-save "Frederick Douglass"` emits valid JSON (`| jq .` clean) even when some sources lack keys.

---

## 2. Windows-native entry point (PowerShell wrapper)

**Labels:** `good first issue`, `help wanted`, `windows`

**Body:**

The CLI is bash; Windows users need WSL/Git Bash. Add `search-person.ps1` mirroring `bin/search-person.js` resolution (MCP_BIN → node_modules → sibling clone) and document it in README Requirements.

**Acceptance:** Wrapper runs `--list-sources` on Windows PowerShell; README no longer says WSL is required.

---

## 3. Preset for journalists: courts, FEC, SEC, Federal Register, Congress

**Labels:** `good first issue`, `enhancement`

**Body:**

Presets exist for genealogy/historical/living/legal. Add `journalism` in `sources.js` with a one-line description, plus a test in `test-sources.js` asserting the resolved source list.

**Acceptance:** `--preset journalism --list-sources`-style resolution is covered by a passing test; README preset list updated.

---

## 4. Show per-source elapsed time in the report footer

**Labels:** `good first issue`, `enhancement`

**Body:**

Slow archives (loc.gov) are the main wait. Record each source's duration and print it in the summary/footer so users know which source to `--exclude` next run. Keep the header format stable for the top-25 section.

**Acceptance:** Report footer lists seconds per source; existing tests still pass; no timing data in the Strongest-matches ranking.

---

## 5. Sample report refresh with a second historical figure

**Labels:** `good first issue`, `documentation`

**Body:**

`sample/sample-report.html` uses illustrative data for one figure. Add a second sample (e.g. Sojourner Truth) generated the same way, clearly labeled illustrative, and link both from the README. No living people, no real API keys in the output.

**Acceptance:** New sample renders standalone (no external assets), labeled illustrative, README links it.
