# search-person

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![Tests](https://img.shields.io/badge/tests-assertions%20passing-brightgreen.svg)](test-sources.js)
[![GitHub stars](https://img.shields.io/github/stars/hunnerchristian4-rgb/search-person?style=social)](https://github.com/hunnerchristian4-rgb/search-person/stargazers)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](GOOD-FIRST-ISSUES.md)
[![Sources: 11 default / 18 selectable](https://img.shields.io/badge/sources-11%20default%20%2F%2018%20selectable-blue.svg)](#selecting-sources)

![Animated terminal demo: npx search-person "Frederick Douglass" producing a ranked report](demo.svg)

**One command searches a name across 11 public archives by default — or any selection of all 18 — and saves a scored Markdown, PDF, and HTML report.**

```text
$ ./search-person.sh --preset genealogy "Frederick Douglass"
PUBLIC RECORDS REPORT — "Frederick Douglass"
Strongest matches: exact-name titles across all sources, ranked and linked
Library of Congress — showing 5 of … · DPLA — showing 5 of … · NARA — …
Saved: reports/frederick-douglass-<date>.md (+ .pdf, .html)
```

Sample report (illustrative data): [`sample/sample-report.html`](sample/sample-report.html)

## Install

```sh
npx search-person "Frederick Douglass"   # once published to npm — not live yet
# today, from a clone (public-records-mcp is its only dependency, itself zero-dependency):
git clone https://github.com/hunnerchristian4-rgb/public-records-mcp ~/OSS/public-records-mcp
git clone https://github.com/hunnerchristian4-rgb/search-person ~/OSS/search-person && cd ~/OSS/search-person && cp .env.example .env
./search-person.sh "Frederick Douglass"   # or: node bin/search-person.js "Frederick Douglass"
```

Node.js ≥ 18 only. The npm package declares `public-records-mcp` as a
dependency, so `npx` pulls both — no separate checkout once published.

Built on [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp),
which exposes eighteen public-records sources as MCP tools. **You choose
which sources to pull from** — run `./search-person.sh --list-sources` for
the full list with descriptions:

- Library of Congress — books, photos, maps, newspapers, manuscripts, audio
- DPLA (Digital Public Library of America) — aggregated library/archive/museum metadata
- CourtListener (Free Law Project) — court opinions, RECAP dockets, judges
- U.S. Census Bureau — ACS, decennial census, and other datasets
- FRED (Federal Reserve Economic Data) — economic time series
- National Archives Catalog (NARA) — federal records descriptions, incl. Freedmen's Bureau
- Smithsonian Open Access — CC0 records and media from all Smithsonian museums
- Europeana — digitized cultural heritage from European libraries, museums, archives
- Congress.gov — bills, resolutions, and members of the U.S. Congress
- Chronicling America — full-text historic U.S. newspaper pages (1770s–1963)
- Internet Archive — texts, audio, movies, images, software, web captures
- HathiTrust — digitized research-library volumes (identifier lookup)
- Wikipedia — encyclopedia article search (REST API)
- FEC (OpenFEC) — federal candidate/committee campaign-finance records
- SEC EDGAR — full-text search of company filings since 2001
- Federal Register — rules, proposed rules, notices, presidential documents
- County property records (NY/FL) — link-out to official county deed/assessment searches
- Business registries (NY/DE/FL) — link-out to official entity searches

### Selecting sources

```sh
./search-person.sh --list-sources                       # all 18 + presets
./search-person.sh --sources loc,nara,chronicling "Jane Doe"
./search-person.sh --preset genealogy "Jane Doe"
./search-person.sh --preset historical --exclude archive "Jane Doe"
./search-person.sh --pick "Jane Doe"                    # interactive numbered menu
```

Short names: `loc dpla courtlistener census fred nara smithsonian europeana
congress chronicling archive hathitrust wikipedia fec sec federalregister
property business`. Presets: `historical` (archives/newspapers),
`living` (Wikipedia/courts/FEC/SEC/Federal Register/Congress/property/business),
`legal` (CourtListener/Congress/Federal Register/SEC/FEC),
`genealogy` (archives/newspapers/Census context), `all` (all 18).
`--sources` can add to a preset; `--exclude` subtracts from either.
With no selection, the original eleven name-searchable sources run.

Non-name sources get sensible mappings when selected: Census shows ACS 2023
state-population **context** and FRED shows recent UNRATE observations —
both labeled context and excluded from match totals. Congress.gov fetches a
members page and filters by name (upstream has no keyword search). SEC EDGAR
searches the exact quoted name in filings. HathiTrust, property, and business
are **link-out sections**: official search pages to open and search manually,
also excluded from match totals.

Each source is independent: a missing key, timeout, or upstream error is
reported under that source's heading and the rest still run.

Output is a clean **PUBLIC RECORDS REPORT**: query and date header, one
section per source with its total match count and top results
(title, date, link), plain-English explanations when a source couldn't
be searched, and a summary verdict. Formatting is done by
`format-report.js` — deterministic templates only, 0% AI. Set `TOP=N`
to change how many results are shown per source (default 5).


## Why not just search each archive yourself?

|  | Manual API / website wrangling | search-person |
| --- | --- | --- |
| One name, every archive | 11+ search UIs or API docs, 11 query syntaxes, 11 result formats | One command; sources run independently, failures are reported per-source |
| Triage | Scroll hundreds of same-name hits, guess which matter | Deterministic Strong / Possible / Loose labels; top-25 Strong matches up front |
| Duplicates | The same record in LOC, DPLA and IA looks like three records | Cross-source dedupe notes ("also in …"), duplicate URLs removed |
| Citations | Copy-paste titles and links into your notes | HTML/PDF/Markdown report, every result numbered and linked to its primary source |
| Missing keys | A dead key kills your script mid-run | That source is skipped with a plain-English note; the rest still run |
| Cost | Paid people-search sites, or hours of clicking | $0 — free public archives, free keys, MIT |

## Requirements

- Node.js ≥ 18 (and `bash` — on Windows use WSL or Git Bash)
- Via npm/npx, [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp)
  is pulled in automatically as a dependency — no separate checkout.
  From a clone, keep a checkout of it next to this repo (or set `MCP_BIN`).

```sh
git clone https://github.com/hunnerchristian4-rgb/public-records-mcp ~/OSS/public-records-mcp
git clone https://github.com/hunnerchristian4-rgb/search-person ~/OSS/search-person
cd ~/OSS/search-person
cp .env.example .env   # then fill in your keys
```

## Usage

```sh
./search-person.sh "Frederick Douglass"
./search-person.sh --all "Frederick Douglass"   # up to 100 results/source
./search-person.sh --exact "Frederick Douglass"      # strong matches only
./search-person.sh --md-only "Frederick Douglass"    # skip PDF/HTML
./search-person.sh --pdf-only "Frederick Douglass"   # skip Markdown
./search-person.sh --no-save "Frederick Douglass"    # print only
./search-person.sh --out ~/Reports --open "Frederick Douglass"
./search-person.sh --preset all "Frederick Douglass"  # all 18 sources
```

Reports **auto-save** to `reports/<name-slug>-<YYYY-MM-DD>.md`, `.pdf`, and `.html` (styled, summary cards, thumbnails when available)
(gitignored). The Markdown file has a query/date table, per-source sections
with linked results, summary verdict, and a sources/method footer. The PDF
is generated by `pdf-report.js` — a zero-dependency Node PDF writer, no
external tools. `--open` opens the saved file on macOS. **Every returned result is listed**
numbered with a clickable link (Markdown links in `.md`, link annotations in `.pdf`,
URLs in terminal), duplicate URLs removed. Results are **relevance-scored** deterministically:
exact full-name phrase in the title (including "Last, First") = **Strong match**,
all name tokens in title = **Possible match**, otherwise **Loose match**; each
source is sorted Strong-first and `--exact` filters to Strong only. Every
report opens with a **Strongest matches** section: the top 25 Strong matches
across all sources (ranked by exact phrase, then date, then thumbnail), each
labeled with its source and linked, before the per-source sections. Records
appearing in multiple sources are marked "also in …" (cross-source dedupe note). Each source header shows
"showing X of Y total"; when an archive's total exceeds what was fetched, the report
says so — use `--all` or refine the query to see more.

Configuration, via environment or a `.env` file next to the script:

- `MCP_BIN` — path to `bin/public-records-mcp.js`
  (default: `~/OSS/public-records-mcp/bin/public-records-mcp.js`)
- `LIMIT` — max results per source (default: `25`); `--all` fetches up to `100`/source (archive API cap), `--limit N` sets it directly
- API keys — see `.env.example`. Library of Congress, Chronicling America,
  Internet Archive, Wikipedia, and the Federal Register need no key, so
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

## Topics

`public-records` `genealogy` `family-history` `archives` `library-of-congress` `nara` `chronicling-america` `mcp` `cli` `historical-research` `zero-dependency`

## License

MIT — see [LICENSE](LICENSE).
