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
const TOOLS = process.env.TOOLS_JSON ? JSON.parse(process.env.TOOLS_JSON)
  : (process.env.TOOLS_CSV || "").split(",").filter(Boolean).map((t, i) => {
      const j = t.indexOf(":"); return { tool: t.slice(0, j), label: t.slice(j + 1), kind: "name", ids: [i + 1] };
    });
const KEY_HINTS = {
  DPLA_API_KEY: "free key: https://pro.dp.la/developers/api-key",
  COURTLISTENER_TOKEN: "free token: https://www.courtlistener.com/profile/api/",
  NARA_API_KEY: "key via Catalog_API@nara.gov",
  SMITHSONIAN_API_KEY: "free key: https://api.data.gov/signup/",
  EUROPEANA_API_KEY: "free key: https://pro.europeana.eu/page/get-api",
  FEC_API_KEY: "free key: https://api.data.gov/signup/",
CONGRESS_API_KEY: "free key: https://api.congress.gov/sign-up/",
FRED_API_KEY: "free key: https://fredaccount.stlouisfed.org/apikeys",
CENSUS_API_KEY: "free key: https://api.census.gov/data/key_signup.html",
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
  if (q && t.includes(" " + q + " ")) return { score: 3, label: "Strong match", exact: true };
  // "Last, First" inverted form counts as strong
  if (tokens.length >= 2) {
    const inv = [tokens[tokens.length - 1], ...tokens.slice(0, -1)].join(" ");
    if (t.includes(" " + inv + " ")) return { score: 3, label: "Strong match", exact: false };
  }
  if (tokens.length && tokens.every((tok) => t.includes(" " + tok + " "))) return { score: 2, label: "Possible match" };
  return { score: 1, label: "Loose match" };
}
function normalizeResult(r) {
  if (!r || typeof r !== "object") return null;
  let title = firstString(r.title) || firstString(r.case_name) || firstString(r.caseName) || firstString(r.name) || "(untitled record)";
  let date = firstString(r.date) || firstString(r.date_filed) || firstString(r.dateFiled) || firstString(r.year) || firstString(r.publish_dates) || undefined;
  if (r.NAME && r.B01003_001E !== undefined) { title = `${r.NAME} — population ${Number(r.B01003_001E).toLocaleString("en-US")} (ACS 2023)`; date = "2023"; }
  else if (r.value !== undefined && r.date && !r.title) title = `UNRATE (unemployment rate): ${r.value}%`;
  const note = firstString(r.how) || undefined;
  const url = firstString(r.url) || firstString(r.link) || undefined;
  let image = firstString(r.thumbnail) || firstString(r.image_url) || firstString(r.image) || firstString(r.media_url) || undefined;
  if (image && !/^https?:\/\//.test(image)) image = undefined;
  const rel = relevance(title);
  return { title, date, url, image, note, score: rel.score, match: rel.label, exact: !!rel.exact };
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
  for (const src of TOOLS) {
    const { label } = src; const kind = src.kind || "name";
    const datas = []; const errors = [];
    for (const id of (src.ids || [])) {
      const msg = byId.get(id);
      if (!msg) { errors.push("Not searched — no response (source may have timed out)."); continue; }
      if (msg.error) { errors.push(plainError(msg.error.message)); continue; }
      const text = (msg.result?.content || []).map((c) => c.text).filter(Boolean).join("\n");
      if (msg.result?.isError) { errors.push(plainError(text)); continue; }
      try { datas.push(JSON.parse(text)); } catch { errors.push("Not searched — unreadable response from source."); }
    }
    if (!datas.length) { unavailable++; sections.push({ label, kind, error: errors[0] || "Not searched." }); continue; }
    searched++;
    let results = []; let total = 0; const notes = [];
    for (const data of datas) {
      const rs = Array.isArray(data.results) ? data.results
        : Array.isArray(data.records) ? data.records
        : Array.isArray(data.observations) ? data.observations : [];
      results = results.concat(rs);
      // Congress filtered page / context / linkout: total = what we show.
      total += (data.query_scope || kind !== "name") ? rs.length
        : (typeof data.total === "number" ? data.total : rs.length);
      if (data.note) notes.push(data.note);
      if (data.query_note) notes.push(data.query_note);
      if (data.query_scope) notes.push("Congress.gov has no keyword search: members page fetched and filtered by name (" + data.query_scope + ").");
    }
    if (errors.length) notes.push(errors.length + " sub-search(es) unavailable: " + errors[0]);
    if (kind === "context") notes.push("Context only — statistical data, not records about this person; excluded from match totals.");
    if (kind === "linkout") notes.push("Link-out — open these official searches and search the name there; excluded from match totals.");
    if (kind === "name") grandTotal += total;
    const seen = new Set(); let dupes = 0;
    let norm = results.map(normalizeResult).filter(Boolean).filter((r) => {
      if (!r.url) return true;
      const k = r.url.replace(/\/+$/, "").toLowerCase();
      if (seen.has(k)) { dupes++; return false; } seen.add(k); return true;
    });
    if (kind === "name") norm.sort((a, b) => b.score - a.score);
    const counts = kind === "name"
      ? { strong: norm.filter(r => r.score === 3).length, possible: norm.filter(r => r.score === 2).length, loose: norm.filter(r => r.score === 1).length }
      : { strong: 0, possible: 0, loose: 0 };
    let filtered = 0;
    if (EXACT && kind === "name") { filtered = norm.length - counts.strong; norm = norm.filter(r => r.score === 3); }
    const shown = TOP > 0 ? norm.slice(0, TOP) : norm;
    sections.push({ label, kind, total, results: shown, fetched: results.length, dupes, counts, filtered, notes });
  }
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
  // Strongest matches: top 25 Strong (score 3) across all sources.
  // Rank: exact phrase (not inverted) > has date > has thumbnail >
  // shorter title; stable archive order breaks remaining ties.
  // Cross-source duplicates (alsoIn) are skipped so each record lists once.
  const strongAll = [];
  for (const sec of sections) {
    if (!sec.results) continue;
    for (const r of sec.results) if (sec.kind === "name" && r.score === 3 && !r.alsoIn) strongAll.push({ ...r, source: sec.label });
  }
  const strongest = strongAll
    .map((r, i) => [r, i])
    .sort(([a, ai], [b, bi]) =>
      (b.exact - a.exact) ||
      (!!b.date - !!a.date) ||
      (!!b.image - !!a.image) ||
      (a.title.length - b.title.length) ||
      (ai - bi))
    .slice(0, 25)
    .map(([r]) => r);
  return { sections, searched, unavailable, grandTotal, crossDupes, strongest, strongTotal: strongAll.length };
}

function verdictLines({ sections, searched, unavailable, grandTotal, crossDupes }) {
  const lines = [];
  lines.push(`Sources searched: ${searched} of ${TOOLS.length}` + (unavailable ? ` (${unavailable} unavailable — see above)` : ""));
  lines.push(`Total matching records: ${fmtNum(grandTotal)}`);
  const strong = sections.reduce((n, s) => n + (s.counts?.strong || 0), 0);
  lines.push(`Strong matches shown: ${fmtNum(strong)}${EXACT ? " (--exact: loose/possible filtered out)" : ""}`);
  if (crossDupes) lines.push(`Cross-source duplicates: ${crossDupes} record(s) also appear in another source (marked "also in …").`);
  const withHits = sections.filter(s => s.kind === "name" && s.total > 0);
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
    const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
    const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const matchWord = (r) => r.score === 3 ? "Strong" : r.score === 2 ? "Possible" : "Loose";
    const ledger = [
      ["Sources searched", `${data.searched} of ${TOOLS.length}`],
      ["Matching records", fmtNum(data.grandTotal)],
      ["Strong matches", fmtNum(strong)],
      ["Also in another source", fmtNum(data.crossDupes)],
    ].map(([k, v]) => `<div class="entry"><dt>${escHtml(k)}</dt><dd>${escHtml(v)}</dd></div>`).join("");
    const index = [`<li><a href="#strongest">Strongest matches</a><span class="dots"></span><span class="idx-n">${fmtNum(data.strongTotal)} strong</span></li>`].concat(sections.map(sec => {
      const n = sec.error ? "not searched" : `${fmtNum(sec.total || 0)} records`;
      return `<li><a href="#${slug(sec.label)}">${escHtml(sec.label)}</a><span class="dots"></span><span class="idx-n">${escHtml(n)}</span></li>`;
    })).join("");
    const strongestHtml = `<section class="strongest" id="strongest"><h2>Strongest matches</h2>` +
      (data.strongest.length
        ? `<p class="meta">Top ${data.strongest.length} of ${fmtNum(data.strongTotal)} strong match${data.strongTotal === 1 ? "" : "es"} across all sources, ranked by exact name in title, then date, then image.</p>` +
          `<div class="rows" role="table" aria-label="Strongest matches">` + data.strongest.map((r, i) =>
            `<div class="row s3" role="row"><span class="no">${i + 1}</span>` +
            `<span class="main">${r.url ? `<a href="${escHtml(r.url)}">${escHtml(r.title)}</a>` : escHtml(r.title)}` +
            `<span class="host">${escHtml(r.source.split(" (")[0])}${r.url ? " &middot; " + escHtml(host(r.url)) : ""}</span></span>` +
            `${r.image ? `<img class="thumb" src="${escHtml(r.image)}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="thumb-empty"></span>`}` +
            `<span class="date">${r.date ? escHtml(r.date) : ""}</span>` +
            `<span class="match">Strong</span></div>`).join("") + `</div>`
        : `<p class="none">No strong matches (exact name in a record title) in the sources searched.</p>`) +
      `</section>`;
    const secs = sections.map(sec => {
      let body = "";
      if (sec.error) body = `<p class="err">${escHtml(sec.error)}</p>`;
      else if (!sec.total) body = `<p class="none">No matching records found.</p>`;
      else {
        body = `<p class="meta">Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)}` +
          (sec.counts ? ` &middot; ${sec.counts.strong} strong, ${sec.counts.possible} possible, ${sec.counts.loose} loose` : "") +
          (sec.filtered ? ` &middot; ${sec.filtered} filtered by --exact` : "") + `</p>`;
        for (const n of (sec.notes || [])) body += `<p class="note">${escHtml(n)}</p>`;
        if (sec.kind === "name" && sec.total > sec.fetched) body += `<p class="note">The archive reports ${fmtNum(sec.total)} in total; ${fmtNum(sec.fetched)} were fetched (per-source cap). Run with --all for up to 100, or refine the query.</p>`;
        body += `<div class="rows" role="table" aria-label="${escHtml(sec.label)} results">` + sec.results.map((r, i) =>
          `<div class="row s${r.score}" role="row">` +
          `<span class="no">${i + 1}</span>` +
          `<span class="main">${r.url ? `<a href="${escHtml(r.url)}">${escHtml(r.title)}</a>` : escHtml(r.title)}` +
          `${r.url ? `<span class="host">${escHtml(host(r.url))}</span>` : ""}` +
          `${r.note ? `<span class="also">${escHtml(r.note)}</span>` : ""}` +
          `${r.alsoIn ? `<span class="also">also in ${escHtml(r.alsoIn.split(" (")[0])}</span>` : ""}</span>` +
          `${r.image ? `<img class="thumb" src="${escHtml(r.image)}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="thumb-empty"></span>`}` +
          `<span class="date">${r.date ? escHtml(r.date) : ""}</span>` +
          `<span class="match" title="${escHtml(r.match)}">${sec.kind === "name" ? matchWord(r) : sec.kind}</span></div>`).join("") + `</div>`;
      }
      return `<section id="${slug(sec.label)}"><h2>${escHtml(sec.label)}</h2>${body}</section>`;
    }).join("\n");
    console.log(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Public Records Report: ${escHtml(QUERY)}</title><style>
:root{--paper:#fdfdfa;--ink:#1a1917;--muted:#6b675f;--faint:#9a958a;--rule:#ddd8cc;--rule-dark:#1a1917;--link:#1a1917;--red:#9c2b1f}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:920px;margin:0 auto;padding:3.5rem 1.5rem 4rem}
header{border-bottom:3px double var(--rule-dark);padding-bottom:1.4rem}
.kicker{font-size:.82rem;color:var(--muted);margin:0 0 .6rem}
h1{font-family:Charter,"Bitstream Charter",Georgia,serif;font-size:2.35rem;line-height:1.12;font-weight:600;letter-spacing:-.01em;margin:0;text-wrap:balance}
h1 .q{font-style:italic}
.meta-line{margin:.9rem 0 0;color:var(--muted);font-size:.92rem}
dl.ledger{display:grid;grid-template-columns:repeat(4,1fr);margin:0;border-bottom:1px solid var(--rule)}
.entry{padding:1rem 1rem 1rem 0}
.entry+.entry{border-left:1px solid var(--rule);padding-left:1rem}
dt{font-size:.8rem;color:var(--muted);margin:0}
dd{margin:.15rem 0 0;font-family:Charter,Georgia,serif;font-size:1.55rem;font-variant-numeric:tabular-nums}
nav.index{padding:1.3rem 0 .4rem;border-bottom:1px solid var(--rule)}
nav.index h2,section>h2{font-family:Charter,Georgia,serif;font-weight:600}
nav.index h2{font-size:1.05rem;margin:0 0 .6rem}
nav.index ol{list-style:none;margin:0;padding:0;columns:2;column-gap:3rem}
nav.index li{display:flex;align-items:baseline;gap:.5rem;padding:.22rem 0;break-inside:avoid;font-size:.93rem}
nav.index a{color:var(--ink);text-decoration:none}
nav.index a:hover{text-decoration:underline;text-underline-offset:3px}
.dots{flex:1;border-bottom:1px dotted var(--faint);transform:translateY(-3px)}
.idx-n{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
section{margin-top:2.6rem}
section>h2{font-size:1.35rem;margin:0;padding-bottom:.45rem;border-bottom:2px solid var(--rule-dark)}
.meta{color:var(--muted);font-size:.9rem;margin:.7rem 0 .2rem;font-variant-numeric:tabular-nums}
.note{color:var(--muted);font-size:.9rem;margin:.2rem 0 .6rem;max-width:65ch}
.err{color:var(--red);margin:.8rem 0}
.none{color:var(--muted);font-style:italic;margin:.8rem 0}
.rows{margin-top:.4rem}
.row{display:grid;grid-template-columns:2.4rem 1fr 3.2rem 5.5rem 4.6rem;gap:.9rem;align-items:baseline;padding:.55rem 0;border-bottom:1px solid var(--rule)}
.no{color:var(--faint);font-size:.85rem;text-align:right;font-variant-numeric:tabular-nums}
.main a{color:var(--link);text-decoration:underline;text-decoration-color:var(--faint);text-underline-offset:3px}
.main a:hover{text-decoration-color:var(--ink)}
.host{display:block;color:var(--faint);font-size:.8rem;margin-top:.1rem}
.also{display:block;color:var(--muted);font-size:.82rem;font-style:italic;margin-top:.1rem}
.thumb{width:3.2rem;height:2.4rem;object-fit:cover;filter:grayscale(35%);border:1px solid var(--rule);align-self:center}
.date{color:var(--muted);font-size:.88rem;font-variant-numeric:tabular-nums;white-space:nowrap}
.match{font-size:.85rem;text-align:right}
.s3 .match{font-weight:600}
.s2 .match{color:var(--muted)}
.s1 .match{color:var(--faint)}
.s1 .main a{color:#4c4942}
.summary p{max-width:68ch;margin:.55rem 0}
footer{margin-top:3.5rem;padding-top:1rem;border-top:3px double var(--rule-dark);color:var(--muted);font-size:.85rem;max-width:72ch}
@media(max-width:640px){.wrap{padding:2rem 1rem 3rem}h1{font-size:1.8rem}dl.ledger{grid-template-columns:1fr 1fr}.entry:nth-child(3){border-left:none;padding-left:0}nav.index ol{columns:1}.row{grid-template-columns:2rem 1fr 4.2rem}.thumb,.thumb-empty,.date{display:none}}
@media print{body{background:#fff}.wrap{max-width:none;padding:0}nav.index{display:none}section{break-inside:avoid-page}.row{break-inside:avoid}a{text-decoration:none}.host::after{content:""}}
</style></head><body><div class="wrap">
<header><p class="kicker">Public records report</p>
<h1><span class="q">&ldquo;${escHtml(QUERY)}&rdquo;</span></h1>
<p class="meta-line">${escHtml(date)} &middot; Historical public archives, name-only search${EXACT ? " &middot; exact (strong) matches only" : ""}</p></header>
<dl class="ledger">${ledger}</dl>
${strongestHtml}
<nav class="index"><h2>Sources</h2><ol>${index}</ol></nav>
${secs}
<section class="summary"><h2>Summary</h2>${verdictLines(data).map(l => `<p>${escHtml(l)}</p>`).join("")}</section>
<footer>Method: name-only search via public-records-mcp and search-person. Deterministic relevance scoring, 0% AI. Strong means the exact name appears in the record title. Same name is not the same person; verify against primary sources. Living-person details are private; do not publish.</footer>
</div></body></html>`);
    return;
  }

  if (format === "md") {
    const md = [`# Public Records Report: "${QUERY}"`, "",
      "| Field | Value |", "| --- | --- |", `| Query | ${QUERY} |`, `| Date | ${date} |`,
      "| Scope | Historical public archives, name-only search |",
      ...(EXACT ? ["| Filter | --exact (strong matches only) |"] : []), ""];
    md.push("## Strongest matches", "");
    if (data.strongest.length) {
      md.push(`Top ${data.strongest.length} of ${fmtNum(data.strongTotal)} strong matches across all sources (exact name in title, ranked by date/image presence):`, "");
      data.strongest.forEach((r, n) => {
        const t = r.title.replace(/\]/g, "\\]");
        md.push(`${n + 1}. ${r.url ? `[${t}](${r.url})` : t}${r.date ? ` (${r.date})` : ""} — ${r.source.split(" (")[0]}`);
      });
      md.push("");
    } else md.push("No strong matches (exact name in a record title) in the sources searched.", "");
    for (const sec of sections) {
      md.push(`## ${sec.label}`, "");
      if (sec.error) md.push(sec.error, "");
      else if (!sec.total) md.push("No matching records found.", "");
      else {
        md.push(`**Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records** (${sec.counts.strong} strong / ${sec.counts.possible} possible / ${sec.counts.loose} loose in fetched${sec.filtered ? `; ${sec.filtered} filtered by --exact` : ""}):`, "");
        for (const n of (sec.notes || [])) md.push(`> ${n}`, "");
        if (sec.kind === "name" && sec.total > sec.fetched) md.push(`> Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use \`--all\` for up to 100, or refine the query to see the rest.`, "");
        if (sec.dupes) md.push(`*${sec.dupes} duplicate link(s) removed.*`, "");
        sec.results.forEach((r, n) => {
          const t = r.title.replace(/\]/g, "\\]");
          md.push(`${n + 1}. ${r.url ? `[${t}](${r.url})` : t}${r.date ? ` (${r.date})` : ""}${sec.kind === "name" ? ` — *${r.match}*` : ""}${r.alsoIn ? ` *(also in ${r.alsoIn.split(" (")[0]})*` : ""}${r.note ? ` — ${r.note}` : ""}`);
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
  out.push("-".repeat(72), "Strongest matches", "-".repeat(72));
  if (data.strongest.length) {
    out.push(`  Top ${data.strongest.length} of ${fmtNum(data.strongTotal)} strong matches across all sources (exact name in title, ranked by date/image presence):`);
    data.strongest.forEach((r, n) => {
      const t = `  ${n + 1}. ${r.title}${r.date ? ` (${r.date})` : ""} — ${r.source.split(" (")[0]}`;
      out.push(pdf && r.url ? t + "\t" + r.url : t);
      if (r.url) out.push("     " + r.url + (pdf ? "\t" + r.url : ""));
    });
  } else out.push("  No strong matches (exact name in a record title) in the sources searched.");
  out.push("");
  for (const sec of sections) {
    out.push("-".repeat(72), sec.label, "-".repeat(72));
    if (sec.error) { out.push("  " + sec.error, ""); continue; }
    if (!sec.total) { out.push("  No matching records found.", ""); continue; }
    out.push(`  Showing ${fmtNum(sec.results.length)} of ${fmtNum(sec.total)} total matching records (${sec.counts.strong} strong / ${sec.counts.possible} possible / ${sec.counts.loose} loose in fetched${sec.filtered ? `; ${sec.filtered} filtered by --exact` : ""}):`);
    for (const n of (sec.notes || [])) out.push(`  Note: ${n}`);
    if (sec.kind === "name" && sec.total > sec.fetched) out.push(`  Note: archive reports ${fmtNum(sec.total)} total; fetched ${fmtNum(sec.fetched)} (per-source cap). Use --all for up to 100, or refine the query.`);
    if (sec.dupes) out.push(`  (${sec.dupes} duplicate link(s) removed.)`);
    sec.results.forEach((r, n) => {
      const t = `  ${n + 1}. ${sec.kind === "name" ? `[${r.match}] ` : ""}${r.title}${r.date ? ` (${r.date})` : ""}${r.alsoIn ? ` (also in ${r.alsoIn.split(" (")[0]})` : ""}`;
      out.push(pdf && r.url ? t + "\t" + r.url : t);
      if (r.url) out.push("     " + r.url + (pdf ? "\t" + r.url : ""));
      if (r.note) out.push("     " + r.note);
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
