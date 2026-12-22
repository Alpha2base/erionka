// The owner's Backup page: builds the zip file in the browser from small pieces, and sends a saved one back in pieces.
// A backup is manifest.json and data/<table>.jsonl: the first line is the column names, then one line per record.

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const enc = new TextEncoder();
const fields = (size, list) => { const v = new DataView(new ArrayBuffer(size)); for (const [at, x, n] of list) n === 4 ? v.setUint32(at, x, true) : v.setUint16(at, x, true); return new Uint8Array(v.buffer); };
const MAX = 0xffffffff;

// A zip file written one entry at a time, each compressed as it arrives, so a large site does not fill the memory.
export function zipWriter(now = new Date()) {
  const parts = [], central = [];
  let at = 0, count = 0;
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  return {
    entry(name) {
      const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(), out = new Response(cs.readable).blob();
      let crc = MAX, size = 0;
      return {
        async write(text) { const d = enc.encode(text); for (const x of d) crc = CRC[(crc ^ x) & 0xff] ^ (crc >>> 8); size += d.length; await w.write(d); },
        async close() {
          await w.close();
          const body = await out, n = enc.encode(name), sum = (crc ^ MAX) >>> 0;
          if (at + body.size > MAX || size > MAX) throw new Error('The site is larger than one zip file can hold (4 GB).');
          const shared = [[0, 20, 2], [2, 0x0800, 2], [4, 8, 2], [6, time, 2], [8, date, 2], [10, sum, 4], [14, body.size, 4], [18, size, 4], [22, n.length, 2]];
          parts.push(fields(30, [[0, 0x04034b50, 4], ...shared.map(([o, v, s]) => [o + 4, v, s])]), n, body);
          central.push(fields(46, [[0, 0x02014b50, 4], [4, 20, 2], ...shared.map(([o, v, s]) => [o + 6, v, s]), [42, at, 4]]), n);
          at += 30 + n.length + body.size; count++;
        },
      };
    },
    finish() {
      const size = central.reduce((s, p) => s + p.length, 0);
      return new Blob([...parts, ...central, fields(22, [[0, 0x06054b50, 4], [8, count, 2], [10, count, 2], [12, size, 4], [16, at, 4]])], { type: 'application/zip' });
    },
  };
}

// The files in a zip: name -> a function giving its lines, unpacked as they are read.
export async function readZip(file) {
  const view = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const from = Math.max(0, file.size - 66000), tail = await view(from, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a zip file.');
  const start = tail.getUint32(e + 16, true), dir = await view(start, start + tail.getUint32(e + 12, true)), files = new Map();
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const n = dir.getUint16(p + 28, true), at = dir.getUint32(p + 42, true), size = dir.getUint32(p + 20, true), method = dir.getUint16(p + 10, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n));
    files.set(name, async function* () {
      const h = await view(at, at + 30), a = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      let s = file.slice(a, a + size).stream();
      if (method === 8) s = s.pipeThrough(new DecompressionStream('deflate-raw'));
      const r = s.getReader(), dec = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await r.read();
        const lines = (rest + (done ? dec.decode() : dec.decode(value, { stream: true }))).split('\n');
        rest = done ? '' : lines.pop();
        for (const l of lines) if (l) yield l;
        if (done) return;
      }
    });
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return files;
}

// api(query or null, body or null) -> the parsed answer. say(text, tables done).
export async function saveSite(api, say) {
  const { tables, site, at } = await api('');
  const zip = zipWriter(), counts = {};
  let n = 0;
  // Children first: a record added meanwhile is then never saved without the one it belongs to.
  for (const t of tables.slice().reverse()) {
    const f = zip.entry(`data/${t}.jsonl`);
    let after = 0, first = true;
    counts[t] = 0;
    do {
      const r = await api(`?table=${t}&after=${after}`);
      if (first) await f.write(JSON.stringify(r.columns) + '\n');
      first = false;
      if (r.rows.length) await f.write(r.rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
      counts[t] += r.rows.length; after = r.next;
      say(`Saving ${t.replace(/_/g, ' ')}: ${counts[t].toLocaleString()} records`, n);
    } while (after !== null);
    await f.close(); n++;
  }
  const m = zip.entry('manifest.json');
  await m.write(JSON.stringify({ app: 'erionka', format: 1, site, at, counts }));
  await m.close();
  return { blob: zip.finish(), counts, at };
}

export async function restoreSite(file, mode, api, say) {
  const files = await readZip(file);
  let man = null;
  try { for await (const l of files.get('manifest.json')()) man = JSON.parse(l); } catch { /* not ours */ }
  if (man?.app !== 'erionka' || man.format !== 1) throw new Error('This is not an Erionka backup, or it is not complete.');
  const { tables } = await api(null, { start: true, site: man.site, mode });
  const people = {}, out = { read: 0, changed: 0, skipped: [] };
  let n = 0;
  for (const t of tables) {
    let columns = null, rows = [], size = 0, seen = 0;
    const send = async (list) => {
      if (!list.length) return;
      const r = await api(null, { table: t, columns, rows: list, mode, site: man.site, people });
      if (r.stop) throw new Error(r.error);
      if (r.ok) { out.changed += r.changed; Object.assign(people, r.moved); } else if (list.length === 1) out.skipped.push({ table: t, row: list[0], why: r.error }); else {
        const half = Math.ceil(list.length / 2);
        await send(list.slice(0, half)); await send(list.slice(half));
      }
    };
    if (files.has(`data/${t}.jsonl`)) for await (const l of files.get(`data/${t}.jsonl`)()) {
      if (!columns) { columns = JSON.parse(l); continue; }
      rows.push(JSON.parse(l)); size += l.length; seen++;
      if (rows.length === 500 || size > 400000) { await send(rows); rows = []; size = 0; say(`Restoring ${t.replace(/_/g, ' ')}: ${seen.toLocaleString()} records`, n); }
    }
    await send(rows);
    if (seen !== (man.counts[t] ?? seen)) throw new Error(`The file is damaged: ${t} has ${seen} records, not ${man.counts[t]}.`);
    out.read += seen; n++;
    say(`Restoring ${t.replace(/_/g, ' ')}: ${seen.toLocaleString()} records`, n);
  }
  await api(null, { finish: true, changed: out.changed });
  return out;
}

if (typeof document !== 'undefined' && document.getElementById('backup')) {
  const $ = (id) => document.getElementById(id);
  let busy = false;
  const api = async (query, body) => {
    for (let go = 0; ; go++) {
      let r;
      try { r = await fetch('/owner/backup' + (query || ''), body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch (e) { r = null; }
      if (r && (r.headers.get('content-type') || '').includes('json')) return r.json();
      // A dropped connection or a busy moment: sending the same rows twice does no harm.
      if (go < 4 && (!r || r.status >= 500)) { await new Promise((k) => setTimeout(k, 1000 * 2 ** go)); continue; }
      const page = r ? new DOMParser().parseFromString(await r.text(), 'text/html') : null;
      throw new Error(page?.querySelector('main p')?.textContent || 'No connection. Try again: an upload carries on from where it stopped.');
    }
  };
  const say = (text, done) => { $('bk-status').hidden = false; $('bk-text').textContent = text; if (done !== undefined) $('bk-bar').value = done; };
  const run = async (job) => {
    if (busy) return;
    busy = true; $('bk-notes').replaceChildren();
    document.querySelectorAll('#backup button').forEach((b) => { b.disabled = true; });
    try { await job(); } catch (e) { say(`Stopped. ${e.message}`); }
    busy = false;
    document.querySelectorAll('#backup button').forEach((b) => { b.disabled = false; });
  };
  addEventListener('beforeunload', (e) => { if (busy) e.preventDefault(); });
  $('bk-save').addEventListener('click', () => run(async () => {
    const { blob, counts, at } = await saveSite(api, say);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `erionka-backup-${at.slice(0, 16).replace(/[T:]/g, '-')}.zip`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say(`Saved ${Object.values(counts).reduce((x, y) => x + y, 0).toLocaleString()} records (${(blob.size / 1e6).toFixed(1)} MB).`, $('bk-bar').max);
  }));
  $('bk-form').addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      const r = await restoreSite($('bk-file').files[0], new FormData(e.target).get('mode'), api, say);
      $('bk-sure').value = '';
      say(`Done. Read ${r.read.toLocaleString()} records; ${r.changed.toLocaleString()} added or changed.`, $('bk-bar').max);
      if (r.skipped.length) {
        const p = document.createElement('p'); p.className = 'note';
        p.textContent = `${r.skipped.length} could not be stored: ${r.skipped.slice(0, 20).map((s) => `${s.table} ${s.row.slice(0, 3).join(' ')} (${s.why})`).join('; ')}`;
        $('bk-notes').append(p);
      }
    });
  });
}
