// Writes Excel, CSV and PDF files with no libraries. Used by the Worker (src/export.js) and, for the Reports dashboard,
// by the browser (insights.js), so it may use nothing that only one of them has.
//
// A report is { title, subtitle, sheets: [{ name, columns, rows }] }.

const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' };

export function fileBytes(format, report) {
  const sheets = report.sheets.filter(Boolean);
  const body = format === 'csv' ? toCsv(sheets) : format === 'xlsx' ? toXlsx(report, sheets) : format === 'pdf' ? toPdf(report, sheets) : null;
  return body && { body, type: TYPES[format] };
}

// A PDF with one picture to a page. pages: [{ jpeg: Uint8Array, w, h }] in pixels; every page is as wide as A4 landscape.
export function picturesPdf(title, pages) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let at = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length; };
  const obj = (n, dict, stream) => { offsets[n] = at; put(`${n} 0 obj\n${dict}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, `<< /Title (${String(title).replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, '\\$&')}) /Producer (Erionka) >>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3, W = 842, H = Math.round((p.h / p.w) * W);
    const draw = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /P Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xref = at, n = offsets.length;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${n} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let o = 0;
  for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

const cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10)) : String(v));

// ---------------------------------------------------------------- CSV

// Cells that a spreadsheet would run as a formula are prefixed with ' (CSV injection).
export const csvCell = (v) => { let s = cellText(v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function toCsv(sheets) {
  const out = [];
  sheets.forEach((s, i) => {
    if (sheets.length > 1) { if (i) out.push(''); out.push(csvCell(s.name)); }
    out.push(s.columns.map(csvCell).join(','));
    for (const r of s.rows) out.push(r.map(csvCell).join(','));
  });
  return '\ufeff' + out.join('\r\n') + '\r\n'; // the byte-order mark makes Excel read UTF-8 names correctly
}

// ---------------------------------------------------------------- Excel (.xlsx)

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

function sheetXml(report, sheet) {
  const top = [[report.title], [report.subtitle || ''], []];
  const all = [...top, sheet.columns, ...sheet.rows];
  const head = top.length + 1; // the column headings' row number
  const widths = sheet.columns.map((c, i) => Math.min(60, Math.max(8, cellText(c).length + 2, ...sheet.rows.slice(0, 300).map((r) => cellText(r[i]).length + 2))));
  const rows = all.map((r, ri) => {
    const style = ri === 0 ? 2 : ri + 1 === head ? 1 : 0;
    const cells = r.map((v, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      const s = style ? ` s="${style}"` : '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
      if (v === null || v === undefined || v === '') return '';
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`;
}

function toXlsx(report, sheets) {
  const used = new Set();
  const names = sheets.map((s, i) => {
    let n = String(s.name || `Sheet ${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || `Sheet ${i + 1}`;
    while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i + 1}`;
    used.add(n.toLowerCase());
    return n;
  });
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8ECFB"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(report, s)]),
  ];
  return zip(files.map(([n, t]) => [n, new TextEncoder().encode(t)]));
}

// A zip archive with stored (uncompressed) entries: enough for .xlsx, and simple to get right.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (d) => { let c = 0xffffffff; for (const b of d) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(entries) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getUTCHours() << 11) | (now.getUTCMinutes() << 5) | (now.getUTCSeconds() >> 1);
  const date = ((now.getUTCFullYear() - 1980) << 9) | ((now.getUTCMonth() + 1) << 5) | now.getUTCDate();
  for (const [name, data] of entries) {
    const n = enc.encode(name), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, n.length, 2], [28, 0, 2]]
      .forEach(([o, v, s]) => (s === 4 ? local.setUint32(o, v, true) : local.setUint16(o, v, true)));
    const cd = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
      .forEach(([o, v, s]) => (s === 4 ? cd.setUint32(o, v, true) : cd.setUint16(o, v, true)));
    parts.push(new Uint8Array(local.buffer), n, data);
    central.push(new Uint8Array(cd.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, entries.length, 2], [10, entries.length, 2], [12, cdSize, 4], [16, offset, 4], [20, 0, 2]]
    .forEach(([o, v, s]) => (s === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true)));
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

// ---------------------------------------------------------------- PDF

// Character widths (thousandths of the font size) for Helvetica and Helvetica-Bold, characters 32 to 126.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const WIN = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
const SUBST = { '→': '->', '←': '<-', '↑': '^', '↓': 'v', '₦': 'N', '✓': 'v', '≥': '>=', '≤': '<=', '×': 'x' };

// Text in the PDF's WinAnsi encoding: Latin-1 plus curly quotes and dashes; anything else becomes close ASCII or "?".
function winAnsi(s) {
  let out = '';
  for (const ch of String(s)) {
    if (SUBST[ch]) { out += SUBST[ch]; continue; }
    const c = ch.codePointAt(0);
    if (c === 9 || c === 10 || c === 13) out += ' ';
    else if (c < 32) continue;
    else if (c < 127 || (c >= 160 && c < 256)) out += ch;
    else if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else { const plain = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); out += plain && plain.codePointAt(0) < 256 ? plain : '?'; }
  }
  return out;
}
const width = (s, size, bold) => { const w = bold ? W_BOLD : W_REG; let t = 0; for (const ch of s) { const c = ch.charCodeAt(0); t += c >= 32 && c <= 126 ? w[c - 32] : 556; } return (t * size) / 1000; };
const pdfStr = (s) => '(' + s.replace(/[\\()]/g, (c) => '\\' + c).replace(/[\u0080-\u00ff]/g, (c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0')) + ')';

// Splits text into lines no wider than max points, breaking long words.
function wrap(text, max, size, bold) {
  const words = winAnsi(text).split(/ +/);
  const lines = [];
  let line = '';
  for (let w of words) {
    while (width(w, size, bold) > max) {
      let i = w.length; while (i > 1 && width(w.slice(0, i), size, bold) > max) i--;
      if (line) { lines.push(line); line = ''; }
      lines.push(w.slice(0, i)); w = w.slice(i);
    }
    const t = line ? `${line} ${w}` : w;
    if (width(t, size, bold) <= max) line = t; else { lines.push(line); line = w; }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

function toPdf(report, sheets) {
  const PW = 842, PH = 595, M = 36, AW = PW - 2 * M; // A4 landscape, in points
  const FS = 8, LH = 10, PAD = 3;
  const pages = [];
  let ops = [], y = 0;
  const text = (x, yy, s, size, bold = false, rgb = '0.06 0.1 0.17') => ops.push(`BT ${rgb} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td ${pdfStr(s)} Tj ET`);
  const rect = (x, yy, w, h, rgb) => ops.push(`${rgb} rg ${x.toFixed(1)} ${yy.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
  const newPage = () => { if (ops.length) pages.push(ops); ops = []; y = PH - M; };
  newPage();
  // Title block on the first page.
  rect(M, y - 4, 40, 3, '0.23 0.36 0.99');
  y -= 22; text(M, y, winAnsi(report.title), 16, true);
  if (report.subtitle) { y -= 14; text(M, y, winAnsi(report.subtitle), 9, false, '0.36 0.4 0.47'); }
  y -= 12; text(M, y, winAnsi(`Exported from Erionka on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`), 7.5, false, '0.36 0.4 0.47');
  y -= 14;

  for (const sheet of sheets) {
    const cols = sheet.columns.length;
    // Natural column widths, then shrunk to fit the page; text wraps inside each column.
    const nat = sheet.columns.map((c, i) => Math.max(width(winAnsi(c), FS, true), ...sheet.rows.slice(0, 400).map((r) => width(winAnsi(cellText(r[i])), FS, false))) + 2 * PAD);
    const total = nat.reduce((a, b) => a + b, 0);
    let ws = nat.map((w) => Math.max(w, 28));
    if (total > AW) {
      const fair = AW / cols;
      const small = nat.filter((w) => w <= fair).reduce((a, b) => a + b, 0);
      const bigN = nat.filter((w) => w > fair).reduce((a, b) => a + b, 0);
      ws = nat.map((w) => (w <= fair ? w : Math.max(40, (w / bigN) * (AW - small))));
      const sum = ws.reduce((a, b) => a + b, 0);
      ws = ws.map((w) => (w * AW) / sum);
    }
    const xs = ws.map((_, i) => M + ws.slice(0, i).reduce((a, b) => a + b, 0));
    const tw = ws.reduce((a, b) => a + b, 0);
    const header = sheet.columns.map((c, i) => wrap(cellText(c), ws[i] - 2 * PAD, FS, true));
    const hh = Math.max(...header.map((l) => l.length)) * LH + 2 * PAD;
    const drawHeader = () => {
      rect(M, y - hh, tw, hh, '0.91 0.93 0.98');
      header.forEach((lines, i) => lines.forEach((l, j) => text(xs[i] + PAD, y - PAD - (j + 1) * LH + 2, l, FS, true)));
      y -= hh;
    };
    if (y - 30 - hh - LH < M + 14) newPage();
    if (sheets.length > 1 || sheet.name) { y -= 6; text(M, y - 8, winAnsi(sheet.name || ''), 11, true); y -= 16; }
    drawHeader();
    sheet.rows.forEach((r, ri) => {
      const cells = r.map((v, i) => wrap(cellText(v), ws[i] - 2 * PAD, FS, false));
      const h = Math.max(1, ...cells.map((l) => l.length)) * LH + 2 * PAD;
      if (y - h < M + 14) { newPage(); drawHeader(); }
      if (ri % 2) rect(M, y - h, tw, h, '0.97 0.975 0.99');
      cells.forEach((lines, i) => lines.forEach((l, j) => {
        const right = typeof r[i] === 'number';
        text(right ? xs[i] + ws[i] - PAD - width(l, FS, false) : xs[i] + PAD, y - PAD - (j + 1) * LH + 2, l, FS);
      }));
      y -= h;
    });
    if (!sheet.rows.length) { text(M + PAD, y - 12, 'Nothing to show.', FS, false, '0.36 0.4 0.47'); y -= 16; }
    y -= 14;
  }
  pages.push(ops);

  // Assemble: catalog, page tree, two fonts, then a page and a content stream per page.
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(''); // page tree, filled in below
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  pages.forEach((p, i) => {
    const foot = `BT 0.36 0.4 0.47 rg /F1 7.5 Tf ${M} ${M - 16} Td ${pdfStr(winAnsi(`${report.title} - page ${i + 1} of ${pages.length}`))} Tj ET`;
    const stream = [...p, foot].join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${content} 0 R >>`));
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info << /Title ${pdfStr(winAnsi(report.title))} /Producer (Erionka) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
