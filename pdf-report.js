#!/usr/bin/env node
/**
 * pdf-report.js — minimal zero-dependency PDF writer with clickable links.
 * Reads report lines on stdin; a line may carry "display<TAB>https://uri"
 * (emitted by format-report.js FORMAT=pdf) which becomes a /Link annotation
 * with a /URI action over that line, rendered blue. Plain text also works.
 * Helvetica, word-wrapped, paginated.
 */
"use strict";
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (buf += d));
process.stdin.on("end", () => {
  const W = 612, H = 792, M = 54, FS = 10, LH = 14;
  const maxChars = 88;
  const clean = (raw) =>
    raw.replace(/[^\x20-\x7E]/g, (c) =>
      c === "—" || c === "–" ? "-" : c === "“" || c === "”" ? '"' : c === "‘" || c === "’" ? "'" : "?");
  const lines = []; // {text, uri?}
  for (const raw of buf.replace(/\r/g, "").split("\n")) {
    const tab = raw.indexOf("\t");
    const uri = tab >= 0 ? raw.slice(tab + 1).trim() : undefined;
    let line = clean(tab >= 0 ? raw.slice(0, tab) : raw);
    if (line.length <= maxChars) { lines.push({ text: line, uri }); continue; }
    let first = true;
    while (line.length > maxChars) {
      let cut = line.lastIndexOf(" ", maxChars);
      if (cut < 20) cut = maxChars;
      lines.push({ text: line.slice(0, cut), uri });
      line = "    " + line.slice(cut).trimStart();
      first = false;
    }
    lines.push({ text: line, uri });
  }
  const perPage = Math.floor((H - 2 * M) / LH);
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  // Reserve ids: 1 catalog, 2 pages, 3 font, then per page: page, content, annots...
  // Build page bodies after assigning annot ids.
  add(`<< /Type /Catalog /Pages 2 0 R >>`);
  add(""); // pages placeholder
  add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  const pageIds = [];
  pages.forEach((pageLines) => {
    const annotIds = [];
    const annotBodies = [];
    pageLines.forEach((l, n) => {
      if (!l.uri || !/^https?:\/\//.test(l.uri)) return;
      const yTop = H - M - n * LH;
      annotBodies.push(
        `<< /Type /Annot /Subtype /Link /Rect [${M} ${yTop - 3} ${W - M} ${yTop + FS}] ` +
        `/Border [0 0 0] /A << /S /URI /URI (${esc(l.uri)}) >> >>`);
    });
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    annotBodies.forEach((_, i) => annotIds.push(contentId + 1 + i));
    pageIds.push(pageId);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${contentId} 0 R ` +
        `/Resources << /Font << /F1 3 0 R >> >>` +
        (annotIds.length ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(" ")}]` : "") + ` >>`);
    let stream = `BT /F1 ${FS} Tf ${LH} TL ${M} ${H - M} Td\n`;
    pageLines.forEach((l, n) => {
      const color = l.uri ? "0 0 0.8 rg " : "0 g ";
      stream += `${n ? "T* " : ""}${color}(${esc(l.text)}) Tj\n`;
    });
    stream += "ET";
    add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    annotBodies.forEach((b) => add(b));
  });
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++)
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  process.stdout.write(Buffer.from(pdf, "latin1"));
});
