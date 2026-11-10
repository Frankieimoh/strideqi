import { useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { downloadCsv, guessColumns, readTableFile } from '../../lib/sheets.js';
import { FACILITY_COLUMNS, GRID3_COLUMNS, formatDate, placeKey, ui } from './shared.js';

const FACILITY_FIELDS = [
  ['lga', 'LGA', true], ['facility', 'Facility', true], ['type', 'Facility type'], ['nhfr', 'NHFR code'],
  ['lat', 'Latitude'], ['lon', 'Longitude'], ['source', 'Coordinate source']
];
const GRID3_FIELDS = [
  ['ref', 'Record ID', true], ['name', 'Facility name', true], ['state', 'State', true], ['lga', 'LGA'],
  ['lat', 'Latitude', true], ['lon', 'Longitude', true], ['nhfr', 'NHFR code'], ['type', 'Facility type']
];

// Super Administrator: add LGAs and facilities from a spreadsheet, and load GRID3.
export default function ImportTab({ api, states, grid3, initialStateId, onDone }) {
  return (
    <div className="space-y-6 p-4">
      <FacilityImport key={initialStateId || 'none'} api={api} states={states} initialStateId={initialStateId} onDone={onDone} />
      <Grid3Load api={api} states={states} grid3={grid3} onDone={onDone} />
    </div>
  );
}

// A picked file, its sheets, and which column holds each field (guessed from
// the column names, then adjustable).
function useTableFile(columnNames, onChange) {
  const [file, setFile] = useState(null);
  const [tables, setTables] = useState([]);
  const [sheet, setSheetIndex] = useState(0);
  const [cols, setCols] = useState({});
  const [error, setError] = useState('');
  const choose = (t, i) => { setSheetIndex(i); setCols(t[i] ? guessColumns(t[i].headers, columnNames) : {}); onChange?.(); };
  async function pick(e) {
    const f = e.target.files?.[0];
    setError('');
    setTables([]);
    setFile(f || null);
    choose([], 0);
    if (!f) return;
    try {
      const t = (await readTableFile(f)).filter((x) => x.rows.length);
      if (!t.length) throw new Error('No rows found in this file.');
      setTables(t);
      choose(t, 0);
    } catch (err) {
      setError(err.message);
    }
  }
  return { file, tables, table: tables[sheet] || null, sheet, setSheet: (i) => choose(tables, i), cols, setCols, error, pick };
}

function ColumnPicker({ fields, headers, cols, setCols, idPrefix }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {fields.map(([key, label, required]) => (
        <label key={key} htmlFor={`${idPrefix}-${key}`} className={ui.label}>
          {label}{required ? ' (needed)' : ''}
          <select id={`${idPrefix}-${key}`} value={cols[key] || ''} onChange={(e) => setCols((c) => ({ ...c, [key]: e.target.value }))} className={ui.field}>
            <option value="">{required ? 'Choose a column' : 'Not in this file'}</option>
            {headers.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

// A clear "Choose a file" button. The browser's own file box loses its button
// look under the app's styles and reads as plain text, so the real input is
// hidden behind this label, which still opens it by click or keyboard.
function FilePicker({ id, accept, onChange, file, hint }) {
  return (
    <div>
      <label htmlFor={id}
        className="inline-flex cursor-pointer items-center gap-2 rounded-lg border-2 border-[#087f73] bg-[#e6f4f0] px-4 py-2.5 text-sm font-semibold text-[#064b3e] transition hover:bg-[#d9efe9] focus-within:ring-2 focus-within:ring-[#087f73]/40">
        <FileUp size={18} aria-hidden="true" />
        {file ? 'Choose a different file' : 'Choose a file'}
        <input id={id} type="file" accept={accept} onChange={onChange} className="sr-only" />
      </label>
      <p className="mt-2 text-sm text-[#2e4a44]">
        {file ? <>Selected: <span className="font-semibold">{file.name}</span></> : <span className="text-[#4a6660]">{hint}</span>}
      </p>
    </div>
  );
}

// "Akwa Ibom (AK), switched on, 31 LGAs" or "Lagos (LA), off, no LGAs yet".
const stateOption = (s) =>
  `${s.name} (${s.code}), ${s.is_active ? 'switched on' : 'off'}, ${s.lgas ? `${s.lgas} LGA${s.lgas === 1 ? '' : 's'}` : 'no LGAs yet'}`;

function FacilityImport({ api, states, initialStateId, onDone }) {
  // Opens on a state that is switched on, since that is where staff are working.
  const [stateId, setStateId] = useState(initialStateId || states.find((s) => s.is_active)?.id || states[0]?.id || '');
  const [preview, setPreview] = useState(null);
  const f = useTableFile(FACILITY_COLUMNS, () => setPreview(null));
  const { cols, setCols } = f;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const rows = () => f.table.rows.map((r) => Object.fromEntries(FACILITY_FIELDS.map(([k]) => [k, cols[k] ? (r[cols[k]] ?? null) : null])))
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v : v === null ? null : String(v)])));
  const ready = f.table && cols.lga && cols.facility && stateId;
  const state = states.find((s) => s.id === stateId);

  async function send(kind) {
    setBusy(true);
    setError('');
    try {
      const body = JSON.stringify({ stateId, fileName: f.file.name, rows: rows() });
      const r = await api(`/locations/import/${kind}`, { method: 'POST', body });
      if (kind === 'preview') setPreview(r);
      else { setPreview(null); onDone(r.message); }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const template = () => downloadCsv('ECEWS_Bridge_facility_import_template.csv',
    ['LGA', 'Facility', 'Facility type', 'NHFR Code', 'Latitude', 'Longitude', 'Coordinate Source'],
    [['Uyo', "St. Luke's Hospital Anua", 'Mission hospital', '03/31/1/2/1/0004', '5.030273', '7.958679', 'GRID3']]);

  return (
    <section aria-labelledby="import-title" className="space-y-4">
      <div>
        <h2 id="import-title" className="text-lg font-bold text-[#17322d]">Import LGAs and facilities</h2>
        <p className="mt-1 max-w-4xl text-sm text-[#4d6660]">
          Nothing is saved until you have seen the preview. An import only adds and fills in: it never deletes, never renames, and never overwrites a code or location already recorded. LGAs are created only for a state that has none yet; after that they are fixed.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-2 rounded-lg border border-[#cddcd7] p-4">
          <p className="font-semibold text-[#17322d]">1. State</p>
          <label htmlFor="imp-state" className={ui.label}>Import into
            <select id="imp-state" value={stateId} onChange={(e) => { setStateId(e.target.value); setPreview(null); }} className={ui.field}>
              {states.map((s) => <option key={s.id} value={s.id}>{stateOption(s)}</option>)}
            </select>
          </label>
        </div>
        <div className="space-y-2 rounded-lg border border-[#cddcd7] p-4">
          <p className="font-semibold text-[#17322d]">2. Spreadsheet</p>
          <p className="text-sm text-[#2e4a44]">Excel (.xlsx) or CSV file with LGA and Facility columns.</p>
          <FilePicker id="imp-file" accept=".xlsx,.csv" onChange={f.pick} file={f.file} hint="No file chosen yet." />
          {f.tables.length > 1 && (
            <label htmlFor="imp-sheet" className={ui.label}>Sheet
              <select id="imp-sheet" value={f.sheet} onChange={(e) => f.setSheet(Number(e.target.value))} className={ui.field}>
                {f.tables.map((t, i) => <option key={t.name} value={i}>{t.name} ({t.rows.length} rows)</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={template} className="inline-flex items-center gap-1 text-sm font-semibold text-[#087f73] hover:underline"><Download aria-hidden="true" className="h-4 w-4" />Download the template</button>
        </div>
        <div className="space-y-2 rounded-lg border border-[#cddcd7] p-4 text-sm text-[#2e4a44]">
          <p className="font-semibold text-[#17322d]">Columns read</p>
          <p>LGA and Facility are needed. Facility type, NHFR Code, Latitude, Longitude and Coordinate Source are used when present. Your coordinates workbook already has these names; other columns are ignored.</p>
        </div>
      </div>
      {f.error && <p role="alert" className="text-sm text-red-700">{f.error}</p>}
      {f.table && (
        <div className="space-y-3 rounded-lg border border-[#cddcd7] p-4">
          <p className="text-sm text-[#2e4a44]"><span className="font-semibold">{f.table.rows.length} rows</span> in {f.file.name}{f.tables.length > 1 ? `, sheet ${f.table.name}` : ''}. Check which column holds what:</p>
          <ColumnPicker fields={FACILITY_FIELDS} headers={f.table.headers} cols={cols} setCols={setCols} idPrefix="imp-col" />
          <button type="button" disabled={!ready || busy} onClick={() => send('preview')} className={ui.primary}>{busy && !preview ? 'Checking…' : 'Check the file'}</button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {preview && (
        <section aria-labelledby="preview-title" className={ui.panel}>
          <h3 id="preview-title" className="text-lg font-bold text-[#17322d]">3. Preview: {f.file.name} into {state?.name}</h3>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              [preview.new_lgas, 'New LGAs', preview.new_lgas > 0],
              [preview.new_facilities, 'New facilities', preview.new_facilities > 0],
              [preview.with_location, 'New, with a location', false],
              [preview.existing, `Already in the system${preview.filled ? ` (${preview.filled} get missing details)` : ''}`, false],
              [preview.skipped, 'Rows skipped', 'warn']
            ].map(([n, label, tone]) => (
              <div key={label} className={`rounded-lg border p-3 ${tone === 'warn' && n ? 'border-[#f1d6a4] bg-[#fffaf1]' : tone ? 'border-[#9fd0c5] bg-[#e6f4f0]' : 'border-[#cddcd7]'}`}>
                <p className={`text-2xl font-bold ${tone === 'warn' && n ? 'text-[#8a4b08]' : 'text-[#17322d]'}`}>{n}</p>
                <p className="text-sm text-[#2e4a44]">{label}</p>
              </div>
            ))}
          </div>
          {preview.new_lga_names.length > 0 && <p className="text-sm text-[#2e4a44]">New LGAs: {preview.new_lga_names.join(', ')}.</p>}
          {preview.problems.length > 0 && (
            <div>
              <h4 className="mb-1 text-sm font-semibold text-[#8a4b08]">Rows that will be skipped</h4>
              <ul className="divide-y divide-[#f1e3c8] text-sm">
                {preview.problems.map((p) => <li key={`${p.row}-${p.text}`} className="grid grid-cols-[80px_1fr] gap-3 py-1.5"><span className="font-semibold">Row {p.row}</span><span>{p.text}</span></li>)}
              </ul>
              {preview.skipped > preview.problems.length && <p className="mt-1 text-xs text-[#4d6660]">Showing the first {preview.problems.length}.</p>}
            </div>
          )}
          {preview.samples.length > 0 && (
            <div>
              <h4 className="mb-1 text-sm font-semibold text-[#17322d]">First rows to be added</h4>
              <ul className="divide-y divide-[#e0e9e6] text-sm">
                {preview.samples.map((s) => <li key={`${s.lga}-${s.facility}`} className="grid grid-cols-[1fr_2fr_1.2fr] gap-3 py-1.5"><span>{s.lga}</span><span>{s.facility}</span><span className="text-[#4d6660]">{s.location}</span></li>)}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || (!preview.new_facilities && !preview.filled)} onClick={() => send('apply')} className={ui.primary}>
              {busy ? 'Importing…' : `Import ${preview.new_lgas ? `${preview.new_lgas} LGAs and ` : ''}${preview.new_facilities} facilities${preview.filled ? `, fill in ${preview.filled}` : ''}`}
            </button>
            <button type="button" onClick={() => setPreview(null)} className={ui.secondary}>Cancel</button>
            <span className="text-sm text-[#4d6660]">Fix the skipped rows in your file and import it again; rows already added are recognised and not duplicated.</span>
          </div>
        </section>
      )}
    </section>
  );
}

function Grid3Load({ api, states, grid3, onDone }) {
  const f = useTableFile(GRID3_COLUMNS);
  const { cols, setCols } = f;
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  const ready = f.table && cols.ref && cols.name && cols.state && cols.lat && cols.lon;
  const ours = new Set(states.map((s) => placeKey(s.name)));
  const keep = f.table && cols.state ? f.table.rows.filter((r) => ours.has(placeKey(r[cols.state]))) : [];

  async function load() {
    setBusy(true);
    setError('');
    try {
      const rows = keep.map((r) => {
        const v = (k) => (cols[k] ? r[cols[k]] ?? null : null);
        const s = (k) => (v(k) === null ? null : String(v(k)));
        return { ref: String(v('ref')), name: String(v('name') ?? ''), state: s('state'), lga: s('lga'), lat: v('lat') ?? '', lon: v('lon') ?? '', nhfr: s('nhfr'), type: s('type') };
      }).filter((r) => r.ref && r.ref !== 'null' && r.name);
      const size = 1000;
      let loadId;
      let total = 0;
      for (let i = 0; i < Math.max(rows.length, 1); i += size) {
        setProgress(`Loading ${Math.min(i + size, rows.length)} of ${rows.length}…`);
        const r = await api('/locations/grid3/load', {
          method: 'POST',
          body: JSON.stringify({ fileName: f.file.name, rows: rows.slice(i, i + size), ...(i === 0 ? { start: true } : { loadId }), ...(i + size >= rows.length ? { finish: true } : {}) })
        });
        loadId = r.loadId;
        if (r.total !== null) total = r.total;
      }
      setProgress('');
      onDone(`GRID3 data loaded: ${total} facilities for ${states.map((s) => s.name).join(', ')}. Coordinators can now use "Look up in GRID3".`);
    } catch (e) {
      setError(e.message);
      setProgress('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="grid3-title" className="space-y-4 border-t border-[#cddcd7] pt-6">
      <div>
        <h2 id="grid3-title" className="text-lg font-bold text-[#17322d]">GRID3 data for "Look up in GRID3"</h2>
        <p className="mt-1 max-w-4xl text-sm text-[#4d6660]">
          Download the GRID3 NGA Health Facilities file (CSV, Excel or GeoJSON) from GRID3 or the Humanitarian Data Exchange, and load it here. Only facilities in the states set up in this system are kept. Loading a newer file replaces the old copy; facility details already saved are not changed.
        </p>
        <p className="mt-2 text-sm font-semibold text-[#2e4a44]">
          {grid3?.rows ? `Loaded: ${grid3.rows} GRID3 facilities from ${grid3.file_name}, on ${formatDate(grid3.loaded_at)}.` : 'Not loaded yet.'}
        </p>
      </div>
      <div className="max-w-md space-y-1">
        <p className={ui.label}>GRID3 file (CSV, Excel or GeoJSON)</p>
        <FilePicker id="g3-file" accept=".csv,.xlsx,.geojson,.json" onChange={f.pick} file={f.file} hint="No GRID3 file chosen yet." />
      </div>
      {f.error && <p role="alert" className="text-sm text-red-700">{f.error}</p>}
      {f.table && (
        <div className="space-y-3 rounded-lg border border-[#cddcd7] p-4">
          <p className="text-sm text-[#2e4a44]"><span className="font-semibold">{f.table.rows.length} rows</span> in {f.file.name}. Check which column holds what:</p>
          <ColumnPicker fields={GRID3_FIELDS} headers={f.table.headers} cols={cols} setCols={setCols} idPrefix="g3-col" />
          {cols.state && <p className="text-sm text-[#2e4a44]">{keep.length} rows are in {states.map((s) => s.name).join(', ')}; the rest are left out.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!ready || !keep.length || busy} onClick={load} className={ui.primary}>{busy ? 'Loading…' : `Load ${keep.length} GRID3 facilities`}</button>
            {progress && <span role="status" className="text-sm text-[#4d6660]">{progress}</span>}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}
