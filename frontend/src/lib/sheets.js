// Reads a spreadsheet the user picked, in the browser, into rows of
// { column name: value }. Excel (.xlsx), CSV and GeoJSON (.geojson/.json).
// The file itself is never uploaded; only the rows the page needs are sent.

export async function readTableFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    const { default: readExcelFile } = await import('read-excel-file/browser');
    const sheets = await readExcelFile(file);
    return sheets.map((s) => toTable(s.sheet, s.data));
  }
  if (name.endsWith('.csv')) {
    const Papa = (await import('papaparse')).default;
    const text = await file.text();
    const parsed = Papa.parse(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true });
    return [toTable('CSV', parsed.data)];
  }
  if (name.endsWith('.geojson') || name.endsWith('.json')) {
    const data = JSON.parse(await file.text());
    const features = Array.isArray(data?.features) ? data.features : [];
    const rows = features.map((f) => {
      const props = { ...(f.properties || {}) };
      const c = f.geometry?.type === 'Point' ? f.geometry.coordinates : null;
      if (c) { props.longitude = props.longitude ?? c[0]; props.latitude = props.latitude ?? c[1]; }
      return props;
    });
    const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    return [{ name: 'GeoJSON', headers, rows }];
  }
  throw new Error('Choose an Excel (.xlsx), CSV or GeoJSON file.');
}

// First non-empty row is the header row.
function toTable(name, data) {
  const start = data.findIndex((r) => r.some((c) => c !== null && String(c).trim() !== ''));
  if (start < 0) return { name, headers: [], rows: [] };
  const headers = data[start].map((h, i) => (h === null || String(h).trim() === '' ? `Column ${i + 1}` : String(h).trim()));
  const rows = data.slice(start + 1)
    .filter((r) => r.some((c) => c !== null && String(c).trim() !== ''))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : r[i] ?? null])));
  return { name, headers, rows };
}

// Picks the column for each field from a list of likely names.
export function guessColumns(headers, options) {
  const norm = (h) => String(h).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const byNorm = new Map(headers.map((h) => [norm(h), h]));
  return Object.fromEntries(Object.entries(options).map(([field, names]) => {
    const hit = names.find((n) => byNorm.has(n));
    return [field, hit ? byNorm.get(hit) : ''];
  }));
}

export function downloadCsv(fileName, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
