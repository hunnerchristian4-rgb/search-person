#!/usr/bin/env node
/**
 * format-report.js — turn public-records-mcp JSON-RPC responses into a
 * clean PUBLIC RECORDS REPORT (text / Markdown / PDF-lines / HTML).
 * Deterministic only: no AI, no network.
 * Env: QUERY, TOOLS_CSV, TOP (0=all), REPORT_DATE, FORMAT, EXACT=1
 * Relevance: exact full-name phrase in title (Strong) > all name tokens
 * in title (Possible) > partial (Loose). Sorted by score within source.
 * --exact (EXACT=1) keeps Strong only.
 */
"use strict";
const TOP = Math.max(0, Number(process.env.TOP) || 0);
const QUERY = process.env.QUERY || "(unknown query)";
const EXACT = process.env.EXACT === "1";
const TOOLS = (process.env.TOOLS_CSV || "").split(",").filter(Boolean).map((t) => {
  const i = t.indexOf(":"); return { tool: t.slice(0, i), label: t.slice(i + 1) };
});
const KEY_HINTS = {
  DPLA_API_KEY: "free key: https://pro.dp.la/developers/api-key",
  COURTLISTENER_TOKEN: "free token: https://www.courtlistener.com/profile/api/",
  NARA_API_KEY: "key via Catalog_API@nara.gov",
  SMITHSONIAN_API_KEY: "free key: https://api.data.gov/signup/",
  EUROPEANA_API_KEY: "free key: https://pro.europeana.eu/page/get-api",
  FEC_API_KEY: "free key: https://api.data.gov/signup/",
};
function plainError(raw) {
  const text = String(raw || "").trim();
  const keyMatch = text.match(/\b([A-Z][A-Z0-9_]*_(?:API_KEY|TOKEN))\b/);
  if (/not set|missing|required/i.test(text) && keyMatch) {
    const hint = KEY_HINTS[keyMatch[1]];
    return `Not searched — no API key set (${keyMatch[1]}). Add it to your .env file${hint ? ` (${hint})` : ""} and re-run.`;
  }
  if (/timed out|timeout/i.test(text)) return "Not searched — the archive took too long to respond. Try again later.";
  if (/HTTP 401|HTTP 403|unauthorized|forbidden|credentials/i.test(text)) return "Not searched — the archive rejected the request (missing or invalid API key). Check your .env keys.";
  if (/HTTP 429|rate limit/i.test(text)) return "Not searched — rate limit hit. Wait a bit and try again.";
  if (/non-JSON/i.test(text)) return "Not searched — the archive returned an unreadable response. Try again later.";
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(text)) return "Not searched — could not reach the archive (network error). Check your connection.";
  return `Not searched — ${text || "unknown error"}`;
}
function firstString(v) {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (Array.isArray(v)) for (const i of v) { const s = firstString(i); if (s) return s; }
  return undefined;
}
const normText = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function relevance(title) {
  const q = normText(QUERY), t = " " + normText(title) + " ";
  const tokens = q.split(" ").filter(Boolean);
  if (q && t.includes(" " + q + " ")) return { score: 3, label: "Strong match" };
  // "Last, First" inverted form counts as strong
  if (tokens.length >= 2) {
    const inv = [tokens[tokens.length - 1], ...tokens.slice(0, -1)].join(" ");
    if (t.includes(" " + inv + " ")) return { score: 3, label: "Strong match" };
  }
  if (tokens.length && tokens.every((tok) => t.includes(" " + tok + " "))) return { score: 2, label: "Possible match" };
  return { score: 1, label: "Loose match" };
}
function normalizeResult(r) {
  if (!r || typeof r !== "object") return null;
  const title = firstString(r.title) || firstString(r.case_name) || firstString(r.caseName) || firstString(r.name) || "(untitled record)";
  const date = firstString(r.date) || firstString(r.date_filed) || firstString(r.dateFiled) || firstString(r.year) || undefined;
  const url = firstString(r.url) || firstString(r.link) || undefined;
  let image = firstString(r.thumbnail) || firstString(r.image_url) || firstString(r.image) || firstString(r.media_url) || undefined;
  if (image && !/^https?:\/\//.test(image)) image = undefined;
  const rel = relevance(title);
  return { title, date, url, image, score: rel.score, match: rel.label };
}
const fmtNum = (n) => typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-US") : String(n);
const escHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function collect(input) {
  const byId = new Map();
  for (const line of input.split("\n")) {
    if (!line.trim()) continue;
    try { const m = JSON.parse(line); if (m.id != null) byId.set(m.id, m); } catch {}
  }
  const sections = []; let searched = 0, unavailable = 0, grandTotal = 0;
  TOOLS.forEach(({ label }, i) => {
    const msg = byId.get(i + 1);
    if (!msg) { unavailable++; sections.push({ label, error: "Not searched — no response (source may have timed out)." }); return; }
    if (msg.error) { unavailable++; sections.push({ label, error: plainError(msg.error.message) }); return; }
    const text = (msg.result?.content || []).map((c) => c.text).filter(Boolean).join("\n");
    if (msg.result?.isError) { unavailable++; sections.push({ label, error: plainError(text) }); return; }
    let data; try { data = JSON.parse(text); } catch { unavailable++; sections.push({ label, error: "Not searched — unreadable response from source." }); return; }
    searched++;
    const results = Array.isArray(data.results) ? data.results : [];
    const total = typeof data.total === "number" ? data.total : results.length;
    grandTotal += total;
    const seen = new Set(); let dupes = 0;
    let norm = results.map(normalizeResult).filter(Boolean).filter((r) => {
      if (!r.url) return true;
      const k = r.url.replace(/\/+$/, "").toLowerCase();
      if (seen.has(k)) { dupes++; return false; } seen.add(k); return true;
    });
    norm.sort((a, b) => b.score - a.score); // stable: archive order within score
    const counts = { strong: norm.filter(r => r.score === 3).length, possible: norm.filter(r => r.score === 2).length, loose: norm.filter(r => r.score === 1).length };
    let filtered = 0;
    if (EXACT) { filtered = norm.length - counts.strong; norm = norm.filter(r => r.score === 3); }
    const shown = TOP > 0 ? norm.slice(0, TOP) : norm;
    sections.push({ label, total, results: shown, fetched: results.length, dupes, counts, filtered });
  });
  // Cross-source dedupe: same normalized URL, or same normalized title+date,
  // appearing in 2+ sources. Mark later copies; count groups.
  const seenCross = new Map(); let crossDupes = 0;
  for (const sec of sections) {
    if (!sec.results) continue;
    for (const r of sec.results) {
      const keys = [];
      if (r.url) keys.push("u:" + r.url.replace(/\/+$/, "").toLowerCase());
      keys.push("t:" + normText(r.title) + "|" + (r.date || ""));
      const prior = keys.map(k => seenCross.get(k)).find(Boolean);
      if (prior && prior !== sec.label) { r.alsoIn = prior; crossDupes++; }
      for (const k of keys) if (!seenCross.has(k)) seenCross.set(k, sec.label);
    }
  }
  return { sections, searched, unavailable, grandTotal, crossDupes };
}

function verdictLines({ sections, searched, unavailable, grandTotal, crossDupes }) {
  const lines = [];
  lines.push(`Sources searched: ${searched} of ${TOOLS.length}` + (unavailable ? ` (${unavailable} unavailable — see above)` : ""));
  lines.push(`Total matching records: ${fmtNum(grandTotal)}`);
  const strong = sections.reduce((n, s) => n + (s.counts?.strong || 0), 0);
  lines.push(`Strong matches shown: ${fmtNum(strong)}${EXACT ? " (--exact: loose/possible filtered out)" : ""}`);
  if (crossDupes) lines.push(`Cross-source duplicates: ${crossDupes} record(s) also appear in another source (marked "also in …").`);
  const withHits = sections.filter(s => s.total > 0);
  if (searched === 0) lines.push("Verdict: No sources could be searched, so nothing can be concluded. Add API keys to .env (Library of Congress needs none) and re-run.");
  else if (grandTotal === 0) lines.push(`Verdict: No records mentioning "${QUERY}" were found in the ${searched} archive${searched === 1 ? "" : "s"} searched. That does not prove the person left no records — try spelling variants, initials, or a middle name.`);
  else lines.push(`Verdict: Records mentioning "${QUERY}" exist in ${withHits.length} of ${searched} archives searched (${withHits.map(h => h.label.split(" (")[0]).join(", ")}). Strong matches list the exact name in the title; verify each record actually refers to the person you mean — same-name matches are common.`);
  if (unavailable > 0 && searched > 0) lines.push(`Note: ${unavailable} source${unavailable === 1 ? " was" : "s were"} not searched, so this report is incomplete.`);
  return lines;
}

function main(input) {
  const data = collect(input);
  const date = process.env.REPORT_DATE || new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const format = process.env.FORMAT || "text";
  const { sections } = data;

  if (format === "html") {
    const strong = sections.reduce((n, s) => n + (s.counts?.strong || 0), 0);
    const cards = [
      ["Sources searched", `${data.searched} of ${TOOLS.length}`],
      ["Total matching records", fmtNum(data.grandTotal)],
      ["Strong matches", fmtNum(strong)],
      ["Cross-source duplicates", fmtNum(data.crossDupes)],
    ].map(([k, v]) => `<div class="card"><div class="num">${escHtml(v)}</div><div class="lbl">${escHtml(k)}</div></div>`).join("");
    const badge = (r) => `<span class="badge s${r.score}">${escHtml(r.match)}</span>`;
    const secs = sections.map(sec => {
      let body = "";
      if (sec.error) body = `<p class="err">${escHtml(sec.error)}</p>`;
      else if (!sec.total) body = `<p>No matching records found.</p>`;
      else {
        body = `<p class="meta">Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total` +
          (sec.counts ? ` · ${sec.counts.strong} strong / ${sec.counts.possible} possible / ${sec.counts.loose} loose in fetched` : "") +
          (sec.filtered ? ` · ${sec.filtered} filtered by --exact` : "") + `</p>`;
        if (sec.total > sec.fetched) body += `<p class="note">Archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use --all for up to 100, or refine the query.</p>`;
        body += "<ol>" + sec.results.map(r =>
          `<li>${r.image ? `<img class="thumb" src="${escHtml(r.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}` +
          `${r.url ? `<a href="${escHtml(r.url)}">${escHtml(r.title)}</a>` : escHtml(r.title)}${r.date ? ` <span class="date">(${escHtml(r.date)})</span>` : ""} ${badge(r)}` +
          `${r.alsoIn ? ` <span class="also">also in ${escHtml(r.alsoIn.split(" (")[0])}</span>` : ""}</li>`).join("") + "</ol>";
      }
      return `<section><h2>${escHtml(sec.label)}</h2>${body}</section>`;
    }).join("\n");
    console.log(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Public Records Report: ${escHtml(QUERY)}</title><style>
body{font-family:Georgia,serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1d2242;background:#f7f9fe;line-height:1.5}
h1{font-size:1.6rem}h2{border-bottom:2px solid #ffe04a;padding-bottom:.2rem;margin-top:2rem}
.cards{display:flex;gap:1rem;flex-wrap:wrap}.card{background:#fff;border:1px solid #d6e0f3;border-radius:8px;padding:1rem;min-width:150px}
.num{font-size:1.5rem;font-weight:bold}.lbl{color:#555;font-size:.85rem}
.badge{font-size:.72rem;padding:.1rem .45rem;border-radius:999px;font-family:sans-serif;vertical-align:middle}
.s3{background:#1a7f37;color:#fff}.s2{background:#ffe04a;color:#1d2242}.s1{background:#e5e7eb;color:#555}
.thumb{height:56px;width:auto;vertical-align:middle;margin-right:.6rem;border-radius:4px}
.err{color:#b42318}.note,.meta{color:#555}.also{color:#666;font-style:italic;font-size:.85rem}
li{margin:.45rem 0}a{color:#175cd3}footer{margin-top:3rem;color:#666;font-size:.85rem}
</style></head><body>
<h1>Public Records Report: &ldquo;${escHtml(QUERY)}&rdquo;</h1>
<p>${escHtml(date)} · Historical public archives, name-only search${EXACT ? " · exact (strong) matches only" : ""}</p>
<div class="cards">${cards}</div>
${secs}
<section><h2>Summary</h2>${verdictLines(data).map(l => `<p>${escHtml(l)}</p>`).join("")}</section>
<footer>Method: name-only search via public-records-mcp + search-person. Deterministic relevance scoring, 0% AI. Same name &ne; same person — verify against primary sources. Living-person details are private; do not publish.</footer>
</body></html>`);
    return;
  }

  if (format === "md") {
    const md = [`# Public Records Report: "${QUERY}"`, "",
      "| Field | Value |", "| --- | --- |", `| Query | ${QUERY} |`, `| Date | ${date} |`,
      "| Scope | Historical public archives, name-only search |",
      ...(EXACT ? ["| Filter | --exact (strong matches only) |"] : []), ""];
    for (const sec of sections) {
      md.push(`## ${sec.label}`, "");
      if (sec.error) md.push(sec.error, "");
      else if (!sec.total) md.push("No matching records found.", "");
      else {
        md.push(`**Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records** (${sec.counts.strong} strong / ${sec.counts.possible} possible / ${sec.counts.loose} loose in fetched${sec.filtered ? `; ${sec.filtered} filtered by --exact` : ""}):`, "");
        if (sec.total > sec.fetched) md.push(`> Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use \`--all\` for up to 100, or refine the query to see the rest.`, "");
        if (sec.dupes) md.push(`*${sec.dupes} duplicate link(s) removed.*`, "");
        sec.results.forEach((r, n) => {
          const t = r.title.replace(/\]/g, "\\]");
          md.push(`${n + 1}. ${r.url ? `[${t}](${r.url})` : t}${r.date ? ` (${r.date})` : ""} — *${r.match}*${r.alsoIn ? ` *(also in ${r.alsoIn.split(" (")[0]})*` : ""}`);
        });
        md.push("");
      }
    }
    md.push("## Summary", "", ...verdictLines(data).flatMap(l => [l, ""]));
    md.push("---", "", "*Method: name-only search across public historical archives via [public-records-mcp](https://github.com/hunnerchristian4-rgb/public-records-mcp) + [search-person](https://github.com/hunnerchristian4-rgb/search-person). Deterministic relevance scoring, 0% AI. Same name ≠ same person — verify against primary sources. Living-person details are private; do not publish.*");
    console.log(md.join("\n"));
    return;
  }

  // text + pdf share layout; pdf lines carry TAB+URI
  const pdf = format === "pdf";
  const out = ["=".repeat(72), "PUBLIC RECORDS REPORT", "=".repeat(72),
    `Query:  "${QUERY}"`, `Date:   ${date}`, "Scope:  Historical public archives, name-only search." + (EXACT ? " Exact (strong) matches only." : ""), ""];
  for (const sec of sections) {
    out.push("-".repeat(72), sec.label, "-".repeat(72));
    if (sec.error) { out.push("  " + sec.error, ""); continue; }
    if (!sec.total) { out.push("  No matching records found.", ""); continue; }
    out.push(`  Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records (${sec.counts.strong} strong / ${sec.counts.possible} possible / ${sec.counts.loose} loose in fetched${sec.filtered ? `; ${sec.filtered} filtered by --exact` : ""}):`);
    if (sec.total > sec.fetched) out.push(`  Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use --all for up to 100, or refine the query.`);
    if (sec.dupes) out.push(`  (${sec.dupes} duplicate link(s) removed.)`);
    sec.results.forEach((r, n) => {
      const t = `  ${n + 1}. [${r.match}] ${r.title}${r.date ? ` (${r.date})` : ""}${r.alsoIn ? ` (also in ${r.alsoIn.split(" (")[0]})` : ""}`;
      out.push(pdf && r.url ? t + "\t" + r.url : t);
      if (r.url) out.push("     " + r.url + (pdf ? "\t" + r.url : ""));
    });
    out.push("");
  }
  out.push("=".repeat(72), "SUMMARY", "=".repeat(72), ...verdictLines(data));
  console.log(out.join("\n"));
}
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (buf += d));
process.stdin.on("end", () => main(buf));
