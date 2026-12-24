#!/usr/bin/env node
/**
 * sources.js — source registry + selection for search-person.
 * 18 public-records-mcp sources. Kinds:
 *  name    — queried by person name
 *  context — statistical context (Census/FRED); NOT person records,
 *            excluded from match totals/strongest/verdict
 *  linkout — official search pages to open manually (property/business/
 *            HathiTrust catalog); excluded from match totals
 * CLI:
 *  node sources.js list
 *  node sources.js pick-parse "<input>"        -> short names csv
 *  node sources.js resolve --name N --limit L [--sources a,b]
 *      [--exclude a,b] [--preset historical] --requests-out F --tools-out F
 */
"use strict";
const fs = require("fs");

const SOURCES = [
  { short: "loc", tool: "loc_search", label: "Library of Congress", kind: "name",
    desc: "books, photos, maps, newspapers, manuscripts, audio" },
  { short: "dpla", tool: "dpla_search", label: "DPLA (Digital Public Library of America)", kind: "name",
    desc: "aggregated library/archive/museum metadata" },
  { short: "courtlistener", tool: "courtlistener_search", label: "CourtListener (Free Law Project)", kind: "name",
    desc: "court opinions, RECAP dockets, judges" },
  { short: "census", tool: "census_data", label: "U.S. Census Bureau", kind: "context",
    desc: "ACS, decennial census, and other datasets (context, not person records)" },
  { short: "fred", tool: "fred_series", label: "FRED (Federal Reserve Economic Data)", kind: "context",
    desc: "economic time series (context, not person records)" },
  { short: "nara", tool: "nara_search", label: "National Archives Catalog (NARA)", kind: "name",
    desc: "federal records descriptions, incl. Freedmen's Bureau" },
  { short: "smithsonian", tool: "smithsonian_search", label: "Smithsonian Open Access", kind: "name",
    desc: "CC0 records and media from all Smithsonian museums" },
  { short: "europeana", tool: "europeana_search", label: "Europeana", kind: "name",
    desc: "digitized cultural heritage from European libraries, museums, archives" },
  { short: "congress", tool: "congress_search", label: "Congress.gov", kind: "name",
    desc: "bills, resolutions, and members of the U.S. Congress" },
  { short: "chronicling", tool: "chronicling_america_search", label: "Chronicling America", kind: "name",
    desc: "full-text historic U.S. newspaper pages (1770s–1963)" },
  { short: "archive", tool: "internet_archive_search", label: "Internet Archive", kind: "name",
    desc: "texts, audio, movies, images, software, web captures" },
  { short: "hathitrust", tool: "hathitrust_search", label: "HathiTrust", kind: "linkout",
    desc: "digitized research-library volumes (identifier lookup; catalog link-out)" },
  { short: "wikipedia", tool: "wikipedia_search", label: "Wikipedia", kind: "name",
    desc: "encyclopedia article search (REST API)" },
  { short: "fec", tool: "fec_search", label: "FEC (OpenFEC)", kind: "name",
    desc: "federal candidate/committee campaign-finance records" },
  { short: "sec", tool: "sec_edgar_search", label: "SEC EDGAR", kind: "name",
    desc: "full-text search of company filings since 2001" },
  { short: "federalregister", tool: "federal_register_search", label: "Federal Register", kind: "name",
    desc: "rules, proposed rules, notices, presidential documents" },
  { short: "property", tool: "property_records_links", label: "County property records (NY/FL)", kind: "linkout",
    desc: "link-out to official county deed/assessment searches" },
  { short: "business", tool: "business_registry_links", label: "Business registries (NY/DE/FL)", kind: "linkout",
    desc: "link-out to official entity searches" },
];

const PRESETS = {
  historical: ["loc", "dpla", "nara", "smithsonian", "europeana", "chronicling", "archive", "hathitrust", "wikipedia"],
  living: ["wikipedia", "courtlistener", "fec", "sec", "federalregister", "congress", "property", "business"],
  legal: ["courtlistener", "congress", "federalregister", "sec", "fec"],
  genealogy: ["loc", "dpla", "nara", "chronicling", "archive", "hathitrust", "census", "smithsonian", "europeana"],
  all: SOURCES.map((s) => s.short),
};
// Default when nothing selected: the original 11 name-searchable sources.
const DEFAULT = ["loc", "dpla", "courtlistener", "nara", "smithsonian", "europeana",
  "chronicling", "archive", "wikipedia", "fec", "federalregister"];

const byShort = new Map(SOURCES.map((s) => [s.short, s]));
const ALIASES = { cl: "courtlistener", ia: "archive", fr: "federalregister", fedreg: "federalregister",
  chroniclingamerica: "chronicling", edgar: "sec", wiki: "wikipedia" };

function fail(msg) { throw new Error(msg); }

function parseList(csv, what) {
  if (!csv) return [];
  return csv.split(",").map((x) => x.trim().toLowerCase().replace(/[\s_-]+/g, "")).filter(Boolean)
    .map((x) => {
      const short = byShort.has(x) ? x : ALIASES[x];
      if (!short) fail(`unknown source "${x}" in ${what}. Valid: ${SOURCES.map((s) => s.short).join(", ")}`);
      return short;
    });
}

function select({ sources, exclude, preset }) {
  let picked;
  if (preset) {
    const p = PRESETS[preset.toLowerCase()];
    if (!p) fail(`unknown preset "${preset}". Valid: ${Object.keys(PRESETS).join(", ")}`);
    picked = [...p];
  } else if (sources) picked = parseList(sources, "--sources");
  else picked = [...DEFAULT];
  if (sources && preset) picked = [...new Set([...picked, ...parseList(sources, "--sources")])];
  const ex = new Set(parseList(exclude, "--exclude"));
  picked = [...new Set(picked)].filter((s) => !ex.has(s));
  if (!picked.length) fail("no sources selected (check --sources/--preset/--exclude).");
  // Keep registry order for stable reports.
  return SOURCES.filter((s) => picked.includes(s.short));
}

/** Tool calls for one source: [{tool, arguments}] or {synthetic: data}. */
function callsFor(src, name, limit) {
  const q = { query: name, limit };
  switch (src.short) {
    case "census":
      return [{ tool: src.tool, arguments: { year: 2023, dataset: "acs/acs5",
        variables: ["NAME", "B01003_001E"], for_geography: "state:*" } }];
    case "fred":
      return [{ tool: src.tool, arguments: { series_id: "UNRATE",
        limit: Math.min(limit, 25), sort_order: "desc" } }];
    case "congress":
      // No upstream keyword search: fetch a wide members page, filter by name.
      return [{ tool: src.tool, arguments: { resource: "members", query: name, limit: 250 } }];
    case "sec":
      return [{ tool: src.tool, arguments: { query: `"${name}"`, limit } }];
    case "hathitrust":
      return [{ synthetic: {
        source: "HathiTrust Digital Library (link-out)", total: 1,
        note: "HathiTrust has no keyword-search API (identifier lookup only: ISBN/OCLC/LCCN/ISSN). " +
          "Open the catalog search below, or get an identifier from Library of Congress results first.",
        results: [{ title: `HathiTrust catalog search: ${name}`,
          url: "https://catalog.hathitrust.org/Search/Home?lookfor=" +
            encodeURIComponent(name) + "&type=all&inst=",
          how: "Search the HathiTrust catalog by author/title, then note the record's ISBN/OCLC/LCCN for identifier lookup." }],
      } }];
    case "property":
      return ["NY", "FL"].map((state) => ({ tool: src.tool, arguments: { state, query: name } }));
    case "business":
      return ["NY", "DE", "FL"].map((state) => ({ tool: src.tool, arguments: { state, query: name } }));
    default:
      return [{ tool: src.tool, arguments: q }];
  }
}

function resolve(opts) {
  const selected = select(opts);
  const limit = Math.min(100, Math.max(1, Number(opts.limit) || 25));
  const requests = [
    { jsonrpc: "2.0", id: 0, method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {},
        clientInfo: { name: "search-person", version: "0.2.0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
  ];
  const tools = []; const synthetic = [];
  let id = 0;
  for (const src of selected) {
    const ids = [];
    for (const call of callsFor(src, opts.name, limit)) {
      id += 1; ids.push(id);
      if (call.synthetic) synthetic.push({ id, data: call.synthetic });
      else requests.push({ jsonrpc: "2.0", id, method: "tools/call",
        params: { name: call.tool, arguments: call.arguments } });
    }
    tools.push({ short: src.short, tool: src.tool, label: src.label, kind: src.kind, ids });
  }
  return { requests, tools, synthetic, selected: selected.map((s) => s.short) };
}

function listText() {
  const lines = ["Sources (use short names with --sources / --exclude):", ""];
  SOURCES.forEach((s, i) => {
    lines.push(`  ${String(i + 1).padStart(2)}. ${s.short.padEnd(16)} ${s.label} — ${s.desc}` +
      (DEFAULT.includes(s.short) ? "  [default]" : ""));
  });
  lines.push("", "Presets (--preset):");
  for (const [k, v] of Object.entries(PRESETS)) lines.push(`  ${k.padEnd(12)} ${v.join(",")}`);
  lines.push("", "Default (no selection): " + DEFAULT.join(","));
  return lines.join("\n");
}

/** Parse interactive picker input: numbers, ranges, names, all, preset:<name>. */
function pickParse(input) {
  const text = String(input || "").trim().toLowerCase();
  if (!text) fail("nothing picked.");
  if (text === "all") return PRESETS.all.join(",");
  if (PRESETS[text]) return PRESETS[text].join(",");
  const picked = [];
  for (const tok of text.split(/[,\s]+/).filter(Boolean)) {
    const range = tok.match(/^(\d+)-(\d+)$/);
    if (range) {
      for (let n = Number(range[1]); n <= Number(range[2]); n++) {
        if (!SOURCES[n - 1]) fail(`picker number ${n} out of range (1-${SOURCES.length}).`);
        picked.push(SOURCES[n - 1].short);
      }
    } else if (/^\d+$/.test(tok)) {
      if (!SOURCES[Number(tok) - 1]) fail(`picker number ${tok} out of range (1-${SOURCES.length}).`);
      picked.push(SOURCES[Number(tok) - 1].short);
    } else picked.push(...parseList(tok, "--pick"));
  }
  if (!picked.length) fail("nothing picked.");
  return [...new Set(picked)].join(",");
}

if (require.main === module) { try {
  const [cmd, ...rest] = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].startsWith("--")) opts[rest[i].slice(2).replace(/-/g, "_")] = rest[++i];
  }
  if (cmd === "list") console.log(listText());
  else if (cmd === "pick-parse") console.log(pickParse(rest.join(" ")));
  else if (cmd === "resolve") {
    const { requests, tools, synthetic } = resolve({
      name: opts.name, limit: opts.limit, sources: opts.sources,
      exclude: opts.exclude, preset: opts.preset,
    });
    fs.writeFileSync(opts.requests_out, requests.map((r) => JSON.stringify(r)).join("\n") + "\n");
    fs.writeFileSync(opts.tools_out, JSON.stringify(tools));
    fs.writeFileSync(opts.synthetic_out, synthetic.map((s) => JSON.stringify({
      jsonrpc: "2.0", id: s.id,
      result: { content: [{ type: "text", text: JSON.stringify(s.data) }] },
    })).join("\n") + (synthetic.length ? "\n" : ""));
    console.error("Sources: " + tools.map((t) => t.short).join(","));
  } else fail("usage: sources.js list | pick-parse <input> | resolve ...");
  } catch (e) { console.error("error: " + e.message); process.exit(2); }
}
module.exports = { SOURCES, PRESETS, DEFAULT, select, callsFor, resolve, pickParse, listText };
