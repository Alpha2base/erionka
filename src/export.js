// Exports: any report or table as an Excel workbook (.xlsx), a PDF file or CSV.
// Everything is generated here, with no libraries: a small zip writer for .xlsx and a small PDF writer
// using the standard Helvetica fonts, so nothing has to be installed and nothing leaves the Worker.
//
// A report is { filename, title, subtitle, sheets: [{ name, columns, rows }] }.
// Cells are strings, numbers, or null/undefined (empty). Numbers stay numbers in Excel.

import { html } from './util.js';
import { fileBytes } from '../public/files.js';

export { csvCell } from '../public/files.js';

export const FORMATS = { xlsx: 'Excel', pdf: 'PDF', csv: 'CSV' };

// The format asked for in ?format=, or null.
export const wantExport = (url) => (FORMATS[url.searchParams.get('format')] ? url.searchParams.get('format') : null);

// "Export: Excel · PDF · CSV" links that keep the page's current filters.
export function exportBar(url, label = 'Export') {
  const href = (f) => { const u = new URLSearchParams(url.searchParams); u.delete('msg'); u.set('format', f); return `?${u}`; };
  return html`<div class="export-bar"><span>${label}</span>${Object.entries(FORMATS).map(([f, l]) => html`<a class="btn quiet small ex-${f}" href="${href(f)}" rel="nofollow">${l}</a>`)}</div>`;
}

export function exportResponse(format, report) {
  const name = String(report.filename || 'report').replace(/[^\w.-]+/g, '-').slice(0, 80);
  const out = fileBytes(format, report);
  if (out) return file(out.body, out.type, `${name}.${format}`);
  throw new Error('Unknown export format');
}

const file = (body, type, filename) => new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${filename}"`, 'cache-control': 'no-store' } });
