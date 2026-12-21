// Reading uploaded spreadsheets: CSV (or pasted text with commas, tabs or semicolons) and Excel (.xlsx).
// No libraries: .xlsx is a zip of XML files, unpacked here with the platform's DecompressionStream.
// The first worksheet is read; cells come back as trimmed strings.

export const MAX_ROWS = 2000;

// RFC 4180 CSV, with the separator guessed from the first line.
export function parseCsv(text) {
  const s = String(text || '').replace(/^\ufeff/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; if (rows.length > MAX_ROWS + 20) break; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  // A cell saved from our own CSV export may start with ' to stop formulas: take it off.
  return rows.map((r) => r.map((x) => x.trim().replace(/^'(?=[=+\-@])/, ''))).filter((r) => r.some((x) => x !== ''));
}

// ---------------------------------------------------------------- .xlsx

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

// The files in a zip archive, by name, read through the central directory.
async function unzip(buf, wanted) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = {}, dec = new TextDecoder();
  for (let k = 0; k < count && p + 46 <= b.length; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!wanted(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = b.subarray(start, start + size);
    if (method === 0) out[name] = dec.decode(data);
    else if (method === 8) out[name] = dec.decode(await inflate(data));
  }
  return out;
}

const unxml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, h) => (d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n.toLowerCase()]));
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const textOf = (x) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');

export async function parseXlsx(buf) {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n) || n === 'xl/_rels/workbook.xml.rels');
  const shared = files['xl/sharedStrings.xml'] ? [...files['xl/sharedStrings.xml'].matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];
  // The first sheet in the workbook's order, else the lowest-numbered sheet file.
  let sheetFile = null;
  const firstId = /<sheet\b[^>]*r:id="([^"]+)"/.exec(files['xl/workbook.xml'] || '')?.[1];
  if (firstId) {
    const target = new RegExp(`<Relationship\\b[^>]*Id="${firstId}"[^>]*Target="([^"]+)"`).exec(files['xl/_rels/workbook.xml.rels'] || '')?.[1]
      || new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${firstId}"`).exec(files['xl/_rels/workbook.xml.rels'] || '')?.[1];
    if (target) sheetFile = 'xl/' + target.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  if (!files[sheetFile]) sheetFile = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)) - Number(b.match(/\d+/)))[0];
  if (!sheetFile) throw new Error('no worksheet');
  const rows = [];
  for (const rm of files[sheetFile].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const t = /t="([^"]+)"/.exec(attrs)?.[1];
      const val = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let s = '';
      if (t === 's') s = shared[Number(val)] ?? '';
      else if (t === 'inlineStr') s = textOf(inner);
      else if (val !== undefined) s = unxml(val);
      const i = ref ? colIndex(ref) : row.length;
      while (row.length < i) row.push('');
      row[i] = s.trim();
    }
    if (row.some((x) => x !== '')) rows.push(row);
    if (rows.length > MAX_ROWS + 20) break;
  }
  return rows;
}

// From a submitted form: an uploaded file (field "file", .xlsx or .csv) or pasted text (field "paste").
export async function rowsFromForm(fd) {
  const f = fd.get('file');
  if (f && typeof f === 'object' && f.size) {
    if (f.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB.');
    const buf = await f.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head[0] === 0x50 && head[1] === 0x4b) {
      try { return await parseXlsx(buf); } catch { throw new Error('That Excel file could not be read. Save it as .xlsx (Excel Workbook) or CSV and try again.'); }
    }
    if (/\.xls$/i.test(f.name || '')) throw new Error('Old .xls files cannot be read. In Excel, choose Save As, then Excel Workbook (.xlsx) or CSV.');
    return parseCsv(new TextDecoder().decode(buf));
  }
  return parseCsv(String(fd.get('paste') || ''));
}

// Finds the heading row (within the first 10 rows) and maps each row to { field: value }.
// fields: { name: [aliases...] }. Returns { records: [{ line, ...fields }], missing: [required fields not found] }.
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function mapColumns(rows, fields, required) {
  const aliases = Object.fromEntries(Object.entries(fields).map(([f, a]) => [f, [f, ...a].map(key)]));
  let headAt = -1, cols = {};
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const found = {};
    rows[i].forEach((h, ci) => { for (const [f, a] of Object.entries(aliases)) if (!(f in found) && a.includes(key(h))) found[f] = ci; });
    if (required.every((r) => r in found)) { headAt = i; cols = found; break; }
  }
  if (headAt < 0) return { records: [], missing: required };
  const records = rows.slice(headAt + 1, headAt + 1 + MAX_ROWS).map((r, i) => {
    const o = { line: headAt + i + 2 };
    for (const [f, ci] of Object.entries(cols)) o[f] = String(r[ci] ?? '').trim();
    return o;
  });
  return { records, missing: [], tooMany: rows.length - headAt - 1 > MAX_ROWS };
}
