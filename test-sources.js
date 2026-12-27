#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const { SOURCES, PRESETS, select, resolve, pickParse } = require("./sources.js");
const dir = __dirname;

// Registry: 18, unique shorts/tools
assert.strictEqual(SOURCES.length, 18);
assert.strictEqual(new Set(SOURCES.map(s => s.short)).size, 18);
assert.strictEqual(new Set(SOURCES.map(s => s.tool)).size, 18);
for (const p of ["historical", "living", "legal", "genealogy", "all"]) assert.ok(PRESETS[p].length, p);
assert.strictEqual(PRESETS.all.length, 18);

// Selection logic
assert.deepStrictEqual(select({ sources: "nara,loc" }).map(s => s.short), ["loc", "nara"]); // registry order
assert.deepStrictEqual(select({ preset: "legal", exclude: "fec" }).map(s => s.short),
  ["courtlistener", "congress", "sec", "federalregister"]);
assert.ok(select({ preset: "genealogy", sources: "wikipedia" }).some(s => s.short === "wikipedia"));
assert.throws(() => select({ sources: "bogus" }), /unknown source/);
assert.throws(() => select({ preset: "bogus" }), /unknown preset/);
assert.throws(() => select({ sources: "loc", exclude: "loc" }), /no sources/);
assert.strictEqual(select({}).length, 11); // default unchanged

// Picker parsing
assert.strictEqual(pickParse("1,6,10-11"), "loc,nara,chronicling,archive");
assert.strictEqual(pickParse("legal"), PRESETS.legal.join(","));
assert.strictEqual(pickParse("all").split(",").length, 18);
assert.throws(() => pickParse("99"), /out of range/);

// Resolve: non-name mappings + multi-call linkouts + synthetic hathitrust
const { requests, tools, synthetic } = resolve({
  name: "Jane Doe", limit: 25, preset: "all" });
const calls = requests.filter(r => r.method === "tools/call");
const byTool = Object.fromEntries(calls.map(c => [c.params.name, c.params.arguments]));
assert.strictEqual(byTool.census_data.for_geography, "state:*");
assert.strictEqual(byTool.fred_series.series_id, "UNRATE");
assert.deepStrictEqual([byTool.congress_search.resource, byTool.congress_search.query], ["members", "Jane Doe"]);
assert.strictEqual(byTool.sec_edgar_search.query, '"Jane Doe"');
assert.strictEqual(calls.filter(c => c.params.name === "property_records_links").length, 2);
assert.strictEqual(calls.filter(c => c.params.name === "business_registry_links").length, 3);
assert.strictEqual(synthetic.length, 1);
assert.ok(synthetic[0].data.results[0].url.includes("catalog.hathitrust.org"));
assert.strictEqual(tools.length, 18);
assert.ok(tools.every(t => t.ids.length >= 1));

// Exercise the report formatter directly with two offline archive responses.
const shared = { title: "Jane Doe in Exampletown", date: "1892-04-01" };
const archives = [
  { label: "Archive A", ids: [1] },
  { label: "Archive B", ids: [2] },
];
const response = (id, results) => JSON.stringify({
  jsonrpc: "2.0", id,
  result: { content: [{ type: "text", text: JSON.stringify({ results }) }] },
});
const report = execFileSync(process.execPath, [path.join(dir, "format-report.js")], {
  encoding: "utf8",
  env: { ...process.env, QUERY: "Jane Doe", TOOLS_JSON: JSON.stringify(archives),
    FORMAT: "text", EXACT: "0", TOP: "0" },
  input: [
    response(1, [
      { ...shared, url: "https://a.example/1" },
      { title: "Jane M Doe" },
      { title: "Doe family register" },
    ]),
    response(2, [{ ...shared, url: "https://b.example/2" }]),
  ].join("\n"),
});
assert.ok(report.includes("[Strong match] Jane Doe in Exampletown (1892-04-01)"));
assert.ok(report.includes("[Possible match] Jane M Doe"));
assert.ok(report.includes("[Loose match] Doe family register"));
// The ranked summary counts one record, but both source citations survive.
assert.ok(report.includes("Top 1 of 1 strong matches"));
assert.ok(report.includes("(also in Archive A)"));
assert.ok(report.includes("https://a.example/1"));
assert.ok(report.includes("https://b.example/2"));

// End-to-end mocked MCP: --preset all renders context/linkout sections,
// excluded from totals; --pick via stdin; --list-sources.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sp-test-"));
const mock = path.join(tmp, "mock-mcp.js");
fs.writeFileSync(mock, `
let buf="";process.stdin.on("data",d=>buf+=d);process.stdin.on("end",()=>{
 for(const line of buf.split("\\n").filter(Boolean)){const m=JSON.parse(line);
  if(m.id==null)continue;
  let data={total:1,results:[{title:"Jane Doe record",url:"https://example.org/"+m.id}]};
  const t=m.params&&m.params.name;
  if(t==="census_data")data={records:[{NAME:"Alabama",B01003_001E:"5108468",state:"01"}]};
  if(t==="fred_series")data={observations:[{date:"2026-11-01",value:4.2}]};
  if(t==="congress_search")data={query_scope:"fetched page only",total:9999,results:[{name:"Doe, Jane",url:"https://congress.gov/x"}]};
  if(t&&t.endsWith("_links"))data={total:1,note:"link-out note",results:[{title:"Official search",url:"https://example.gov/",how:"search name there"}]};
  console.log(JSON.stringify({jsonrpc:"2.0",id:m.id,result:{content:[{type:"text",text:JSON.stringify(data)}]}}));
 }});`);
const env = { ...process.env, MCP_BIN: mock };
const run = (args, input) => execFileSync("bash",
  [path.join(dir, "search-person.sh"), ...args],
  { env, input, encoding: "utf8", cwd: tmp });
const all = run(["--preset", "all", "--no-save", "Jane Doe"]);
for (const label of ["U.S. Census Bureau", "FRED", "HathiTrust", "County property records", "Business registries", "SEC EDGAR", "Congress.gov"])
  assert.ok(all.includes(label), "missing " + label);
assert.ok(all.includes("population 5,108,468"), "census shape");
assert.ok(all.includes("UNRATE (unemployment rate): 4.2%"), "fred shape");
assert.ok(all.includes("Context only"), "context note");
assert.ok(all.includes("search name there"), "linkout how");
assert.ok(!all.includes("9,999"), "congress total not inflated");
const picked = run(["--pick", "--no-save", "Jane Doe"], "1,13\n");
assert.ok(picked.includes("Library of Congress") && picked.includes("Wikipedia"));
assert.ok(!picked.includes("Europeana\n---"), "picker excluded unpicked");
const listed = run(["--list-sources"]);
assert.strictEqual((listed.match(/^\s+\d+\./gm) || []).length, 18);
const excluded = run(["--preset", "historical", "--exclude", "loc,archive", "--no-save", "Jane Doe"]);
assert.ok(!excluded.includes("Library of Congress\n---") && excluded.includes("Chronicling America"));
console.log("test-sources: all assertions passed");
