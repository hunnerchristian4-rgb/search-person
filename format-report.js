#!/usr/bin/env node
/**
 * format-report.js — turn public-records-mcp JSON-RPC responses into a
 * clean, human-readable PUBLIC RECORDS REPORT.
 *
 * Deterministic template formatting only: no AI, no network, no guessing.
 * Reads newline-delimited JSON-RPC messages on stdin (the stdout of the
 * MCP server), writes the report to stdout.
 *
 * Environment:
 *   QUERY      The name that was searched (for the report header)
 *   TOOLS_CSV  "tool:Label,tool:Label,..." in query order; response ids
 *              1..N map to this order (id 0 is initialize)
 *   TOP        Max results shown per source (default 5)
 *   REPORT_DATE  Override report date string (for tests)
 */
"use strict";

const TOP = Math.max(0, Number(process.env.TOP) || 0); // 0 = every returned result
const QUERY = process.env.QUERY || "(unknown query)";
const TOOLS = (process.env.TOOLS_CSV || "")
  .split(",")
  .filter(Boolean)
  .map((t) => {
    const i = t.indexOf(":");
    return { tool: t.slice(0, i), label: t.slice(i + 1) };
  });

const KEY_HINTS = {
  DPLA_API_KEY: "free key: https://pro.dp.la/developers/api-key",
  COURTLISTENER_TOKEN: "free token: https://www.courtlistener.com/profile/api/",
  NARA_API_KEY: "key via Catalog_API@nara.gov",
  SMITHSONIAN_API_KEY: "free key: https://api.data.gov/signup/",
  EUROPEANA_API_KEY: "free key: https://pro.europeana.eu/page/get-api",
  FEC_API_KEY: "free key: https://api.data.gov/signup/",
};

/** Translate a raw tool error into plain English. */
function plainError(raw) {
  const text = String(raw || "").trim();
  const keyMatch = text.match(/\b([A-Z][A-Z0-9_]*_(?:API_KEY|TOKEN))\b/);
  if (/not set|missing|required/i.test(text) && keyMatch) {
    const hint = KEY_HINTS[keyMatch[1]];
    return (
      `Not searched — no API key set (${keyMatch[1]}). ` +
      `Add it to your .env file${hint ? ` (${hint})` : ""} and re-run.`
    );
  }
  if (/timed out|timeout/i.test(text))
    return "Not searched — the archive took too long to respond. Try again later.";
  if (/HTTP 401|HTTP 403|unauthorized|forbidden|credentials/i.test(text))
    return "Not searched — the archive rejected the request (missing or invalid API key). Check your .env keys.";
  if (/HTTP 429|rate limit/i.test(text))
    return "Not searched — rate limit hit. Wait a bit and try again.";
  if (/non-JSON/i.test(text))
    return "Not searched — the archive returned an unreadable response. Try again later.";
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(text))
    return "Not searched — could not reach the archive (network error). Check your connection.";
  return `Not searched — ${text || "unknown error"}`;
}

function firstString(v) {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (Array.isArray(v)) {
    for (const item of v) {
      const s = firstString(item);
      if (s) return s;
    }
  }
  return undefined;
}

/** Normalize one result record from any source to {title, date, url}. */
function normalizeResult(r) {
  if (!r || typeof r !== "object") return null;
  const title =
    firstString(r.title) ||
    firstString(r.case_name) ||
    firstString(r.caseName) ||
    firstString(r.name) ||
    "(untitled record)";
  const date =
    firstString(r.date) ||
    firstString(r.date_filed) ||
    firstString(r.dateFiled) ||
    firstString(r.year) ||
    undefined;
  const url = firstString(r.url) || firstString(r.link) || undefined;
  return { title, date, url };
}

function fmtNum(n) {
  return typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-US")
    : String(n);
}

function main(input) {
  const byId = new Map();
  for (const line of input.split("\n")) {
    if (!line.trim()) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id != null) byId.set(msg.id, msg);
    } catch {
      /* ignore non-JSON noise */
    }
  }

  const date =
    process.env.REPORT_DATE ||
    new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

  const out = [];
  out.push("=".repeat(72));
  out.push("PUBLIC RECORDS REPORT");
  out.push("=".repeat(72));
  out.push(`Query:  "${QUERY}"`);
  out.push(`Date:   ${date}`);
  out.push("Scope:  Historical public archives, name-only search.");
  out.push("");

  let searched = 0;
  let unavailable = 0;
  let grandTotal = 0;
  const hitsBySource = [];
  const sections = [];

  TOOLS.forEach(({ label }, i) => {
    out.push("-".repeat(72));
    out.push(label);
    out.push("-".repeat(72));
    const msg = byId.get(i + 1);

    if (!msg) {
      unavailable++;
      sections.push({label, error:"Not searched — no response (source may have timed out)."});
      out.push("  Not searched — no response (source may have timed out).");
      out.push("");
      return;
    }
    if (msg.error) {
      unavailable++;
      sections.push({label, error:plainError(msg.error.message)});
      out.push(`  ${plainError(msg.error.message)}`);
      out.push("");
      return;
    }
    const text = (msg.result?.content || [])
      .map((c) => c.text)
      .filter(Boolean)
      .join("\n");
    if (msg.result?.isError) {
      unavailable++;
      sections.push({label, error:plainError(text)});
      out.push(`  ${plainError(text)}`);
      out.push("");
      return;
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      unavailable++;
      sections.push({label, error:"Not searched — unreadable response from source."});
      out.push("  Not searched — unreadable response from source.");
      out.push("");
      return;
    }

    searched++;
    const results = Array.isArray(data.results) ? data.results : [];
    const total =
      typeof data.total === "number" ? data.total : results.length;
    grandTotal += total;
    hitsBySource.push({ label, total });
    const seen=new Set(); let dupes=0;
    const norm=results.map(normalizeResult).filter(Boolean).filter(r=>{
      if(!r.url) return true;
      const k=r.url.replace(/\/+$/,"").toLowerCase();
      if(seen.has(k)){dupes++;return false;} seen.add(k); return true;});
    const shown = TOP>0 ? norm.slice(0,TOP) : norm;
    sections.push({label,total,results:shown,fetched:results.length,dupes});

    if (total === 0) {
      out.push("  No matching records found.");
      out.push("");
      return;
    }
    const sec=sections[sections.length-1];
    out.push(`  Showing ${fmtNum(sec.results.length)} of ${fmtNum(total)} total matching record${total===1?"":"s"}:`);
    if (total > results.length)
      out.push(`  Note: archive reports ${fmtNum(total)} total; fetched ${fmtNum(results.length)} (per-source cap). Use --all for up to 100, or refine the query to see the rest.`);
    if (sec.dupes) out.push(`  (${sec.dupes} duplicate link${sec.dupes===1?"":"s"} removed.)`);
    sec.results.forEach((r, n) => {
      out.push(`  ${n + 1}. ${r.title}${r.date ? ` (${r.date})` : ""}`);
      if (r.url) out.push(`     ${r.url}`);
    });
    out.push("");
  });

  out.push("=".repeat(72));
  out.push("SUMMARY");
  out.push("=".repeat(72));
  out.push(
    `Sources searched: ${searched} of ${TOOLS.length}` +
      (unavailable ? ` (${unavailable} unavailable — see above)` : ""),
  );
  out.push(`Total matching records: ${fmtNum(grandTotal)}`);
  const withHits = hitsBySource.filter((h) => h.total > 0);
  if (searched === 0) {
    out.push(
      "Verdict: No sources could be searched, so nothing can be concluded. " +
        "Add API keys to .env (Library of Congress needs none) and re-run.",
    );
  } else if (grandTotal === 0) {
    out.push(
      `Verdict: No records mentioning "${QUERY}" were found in the ` +
        `${searched} archive${searched === 1 ? "" : "s"} searched. ` +
        "That does not prove the person left no records — try spelling " +
        "variants, initials, or a middle name.",
    );
  } else {
    out.push(
      `Verdict: Records mentioning "${QUERY}" exist in ` +
        `${withHits.length} of ${searched} archives searched ` +
        `(${withHits.map((h) => h.label.split(" (")[0]).join(", ")}). ` +
        "Open the links above to verify each record actually refers to " +
        "the person you mean — same-name matches are common.",
    );
  }
  if (unavailable > 0 && searched > 0) {
    out.push(
      `Note: ${unavailable} source${unavailable === 1 ? " was" : "s were"} ` +
        "not searched, so this report is incomplete.",
    );
  }
  if ((process.env.FORMAT||"text")==="md") {
    const md=[];
    md.push(`# Public Records Report: "${QUERY}"`,"");
    md.push("| Field | Value |","| --- | --- |",`| Query | ${QUERY} |`,`| Date | ${date} |`,"| Scope | Historical public archives, name-only search |","");
    for (const sec of sections){
      md.push(`## ${sec.label}`,"");
      if (sec.error) md.push(sec.error,"");
      else if (!sec.total) md.push("No matching records found.","");
      else { md.push(`**Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records:**`,"");
        if (sec.total > sec.fetched) md.push(`> Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use \`--all\` for up to 100, or refine the query to see the rest.`,"");
        if (sec.dupes) md.push(`*${sec.dupes} duplicate link(s) removed.*`,"");
        sec.results.forEach((r,n)=>{ const t=r.title.replace(/\]/g,"\\]"); md.push(`${n+1}. ${r.url?`[${t}](${r.url})`:t}${r.date?` (${r.date})`:""}`); });
        md.push(""); }
    }
    md.push("## Summary","","| Metric | Value |","| --- | --- |",
      `| Sources searched | ${searched} of ${TOOLS.length} |`,
      `| Total matching records | ${fmtNum(grandTotal)} |`,"");
    // verdict lines are last lines of text report after Total line
    const vi=out.findIndex(l=>l.startsWith("Total matching records:"));
    out.slice(vi+1).forEach(l=>md.push(l,""));
    md.push("---","","*Method: name-only search across public historical archives via [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp) + [search-person](https://github.com/hunnerchristian4-rgb/search-person). Deterministic formatting, 0% AI. Same name \u2260 same person \u2014 verify against primary sources. Living-person details are private; do not publish.*");
    console.log(md.join("\n"));
  } else if ((process.env.FORMAT||"")==="pdf") {
    // display line + optional TAB + URI for pdf-report.js link annotations
    const urlByLine=new Map();
    // rebuild: walk sections in order matching text layout is fragile; instead emit from sections
    const lines=[];
    lines.push("=".repeat(72),"PUBLIC RECORDS REPORT","=".repeat(72),
      `Query:  "${QUERY}"`,`Date:   ${date}`,"Scope:  Historical public archives, name-only search.","");
    for (const sec of sections){
      lines.push("-".repeat(72),sec.label,"-".repeat(72));
      if (sec.error) lines.push("  "+sec.error,"");
      else if (!sec.total) lines.push("  No matching records found.","");
      else {
        lines.push(`  Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records:`);
        if (sec.total>sec.fetched) lines.push(`  Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use --all for up to 100, or refine the query.`);
        if (sec.dupes) lines.push(`  (${sec.dupes} duplicate link(s) removed.)`);
        sec.results.forEach((r,n)=>{
          const t=`  ${n+1}. ${r.title}${r.date?` (${r.date})`:""}`;
          lines.push(r.url? t+"\t"+r.url : t);
          if (r.url) lines.push("     "+r.url+"\t"+r.url);
        });
        lines.push("");
      }
    }
    const vi=out.findIndex(l=>l.startsWith("SUMMARY"));
    out.slice(vi-1).forEach(l=>lines.push(l));
    console.log(lines.join("\n"));
  } else console.log(out.join("\n"));
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (buf += d));
process.stdin.on("end", () => main(buf));
