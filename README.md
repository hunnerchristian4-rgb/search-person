# search-person

Search a person's name across public historical archives in one command.
Built on [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp),
which exposes nine public-records sources as MCP tools; this script queries
the six name-searchable ones:

| Source | Tool | API key |
| --- | --- | --- |
| Library of Congress | `loc_search` | none |
| DPLA (Digital Public Library of America) | `dpla_search` | `DPLA_API_KEY` |
| CourtListener | `courtlistener_search` | `COURTLISTENER_TOKEN` |
| NARA (National Archives Catalog) | `nara_search` | `NARA_API_KEY` |
| Smithsonian Open Access | `smithsonian_search` | `SMITHSONIAN_API_KEY` |
| Europeana | `europeana_search` | `EUROPEANA_API_KEY` |

The other three public-records-mcp sources — Census (`census_data`), FRED
(`fred_series`), and Congress.gov (`congress_search`) — are statistical /
legislative rather than name-searchable, so they're not queried here. Use
the MCP server directly for those.

Each source is independent: a missing key, timeout, or upstream error is
reported under that source's heading and the rest still run.

Output is a clean **PUBLIC RECORDS REPORT**: query and date header, one
section per source with its total match count and top results
(title, date, link), plain-English explanations when a source couldn't
be searched, and a summary verdict. Formatting is done by
`format-report.js` — deterministic templates only, 0% AI. Set `TOP=N`
to change how many results are shown per source (default 5).

## Requirements

- Node.js ≥ 18
- A checkout of
  [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp)
  (zero dependencies — no `npm install` needed)

```sh
git clone https://github.com/hunnerchristian4-rgb/public-records-mcp ~/OSS/public-records-mcp
git clone https://github.com/hunnerchristian4-rgb/search-person ~/OSS/search-person
cd ~/OSS/search-person
cp .env.example .env   # then fill in your keys
```

## Usage

```sh
./search-person.sh "Frederick Douglass"
LIMIT=25 ./search-person.sh "Frederick Douglass"
```

Configuration, via environment or a `.env` file next to the script:

- `MCP_BIN` — path to `bin/public-records-mcp.js`
  (default: `~/OSS/public-records-mcp/bin/public-records-mcp.js`)
- `LIMIT` — max results per source (default: `10`)
- API keys — see `.env.example`. The Library of Congress needs no key, so
  the script works out of the box; the other sources light up as you add
  (free) keys.

## Privacy guardrails

This tool is for **historical and genealogical research** in public
archives — newspapers, catalogs, court opinions, museum collections.

- **Search by name only.** Never put dates of birth, addresses, phone
  numbers, or other personal identifiers in the query. They don't help in
  historical archives, and they leak sensitive data to third-party APIs.
- **Living people:** these archives mostly hold historical material, but a
  name search can still surface records about living people (especially
  CourtListener). Treat anything you find about a living person as private:
  don't publish it, don't use it to contact them, and don't build profiles
  on people who haven't consented. If you're researching your own family,
  keep living relatives' details out of anything you share publicly.
- Results are leads, not proof. Same name ≠ same person — verify against
  primary sources before drawing conclusions.

## Troubleshooting

- **`API_KEY_INVALID` from Smithsonian** — Smithsonian keys are issued
  through [api.data.gov](https://api.data.gov/signup/). This error usually
  means the key was copied with surrounding whitespace/quotes, hasn't
  finished activating (wait a few minutes after signup), or is a key for a
  different api.data.gov service. Re-copy it into `.env` as
  `SMITHSONIAN_API_KEY=...` with no quotes, and confirm the same key works
  at `https://api.si.edu/openaccess/api/v1.0/search?q=test&api_key=YOUR_KEY`.
- **A source says its key is missing** — copy `.env.example` to `.env` and
  fill in that variable; signup links are in the file. Keys are read from
  the environment only and are never printed or committed (`.env` is
  gitignored).
- **`public-records-mcp not found`** — clone it (see Requirements) or set
  `MCP_BIN` to your checkout's `bin/public-records-mcp.js`.
- **Library of Congress timeouts** — loc.gov is occasionally slow; re-run,
  or lower `LIMIT`. Other sources are unaffected.

## License

MIT — see [LICENSE](LICENSE).
