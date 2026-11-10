import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, FileText, Table2 } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { downloadCsv, downloadReportPdf, downloadXlsx } from '../lib/reportExport.js';

// Reports (requirements section 14). Pick a report, narrow it with the
// filters, look at the preview, then download it as Excel, CSV or PDF. Rows
// are limited to the user's area by the server; each download is recorded.

const PREVIEW_ROWS = 50;
const select = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d]';

function FilterSelect({ id, label, value, onChange, children, disabled }) {
  return (
    <div className="min-w-[10rem] flex-1">
      <label htmlFor={id} className="block text-xs font-semibold text-[#4d6660]">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={select}>{children}</select>
    </div>
  );
}

export default function Reports({ token, onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const [catalog, setCatalog] = useState(null);
  const [report, setReport] = useState({ key: null, data: null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const name = params.get('report') || catalog?.reports[0]?.name || '';
  const f = {
    state: params.get('state') || '',
    lga: params.get('lga') || '',
    facility: params.get('facility') || '',
    year: params.get('year') || '',
    quarter: params.get('quarter') || ''
  };
  const query = new URLSearchParams();
  if (f.state) query.set('state_id', f.state);
  if (f.lga) query.set('lga_id', f.lga);
  if (f.facility) query.set('facility_id', f.facility);
  if (f.year) query.set('year', f.year);
  if (f.year && f.quarter) query.set('quarter', f.quarter);
  const qs = query.toString();
  const key = `${name}?${qs}`;

  useEffect(() => {
    let active = true;
    api('/reports')
      .then((data) => { if (active) setCatalog(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!name) return undefined;
    let active = true;
    api(`/reports/${name}${qs ? `?${qs}` : ''}`)
      .then((data) => { if (active) { setReport({ key, data }); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, name, qs, key]);

  const set = (changes) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
    setMessage('');
  };

  const options = catalog?.options;
  const lgas = (options?.lgas || []).filter((l) => !f.state || l.state_id === f.state);
  const lgaIds = new Set(lgas.map((l) => l.id));
  const facilities = (options?.facilities || []).filter((x) => (f.lga ? x.lga_id === f.lga : lgaIds.has(x.lga_id)));
  const current = catalog?.reports.find((r) => r.name === name);
  const data = report.key === key ? report.data : null;
  const timeFilter = name !== 'team_registry';

  const filterText = [
    f.state && options?.states.find((s) => s.id === f.state)?.name,
    f.lga && `${lgas.find((l) => l.id === f.lga)?.name} LGA`,
    f.facility && facilities.find((x) => x.id === f.facility)?.name,
    timeFilter && f.year && (f.quarter ? `${f.year} Q${f.quarter}` : f.year)
  ].filter(Boolean).join(' · ');

  async function download(format) {
    setBusy(format);
    setError('');
    try {
      // Fetch again with the format, so the server records the download.
      const fresh = await api(`/reports/${name}?${new URLSearchParams({ ...Object.fromEntries(query), format })}`);
      if (format === 'csv') downloadCsv(fresh);
      if (format === 'xlsx') await downloadXlsx(fresh);
      if (format === 'pdf') await downloadReportPdf(fresh, filterText);
      setMessage(`Downloaded ${fresh.rows.length} rows.`);
    } catch (err) {
      setError(err.message || 'The download did not work.');
    } finally {
      setBusy('');
    }
  }

  if (catalog && !catalog.reports.length) {
    return <p className="rounded-xl border border-dashed border-[#c9d8d4] bg-white p-8 text-center text-sm text-[#65857e]">Reports are not available for your role.</p>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-[#123f3a]">Reports</h2>
        <p className="mt-1 max-w-3xl text-sm text-[#65857e]">
          Pick a report, narrow it down, then download it as Excel, CSV or PDF. You only get rows from your own area. Downloads are
          recorded. To print one plan in the CQI tool layout, open the plan and use "Print plan (PDF)" on its Overview tab.
        </p>
      </div>

      {catalog && (
        <div role="tablist" aria-label="Reports" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {catalog.reports.map((r) => (
            <button key={r.name} type="button" role="tab" aria-selected={r.name === name} onClick={() => set({ report: r.name })}
              className={`rounded-xl border p-3 text-left ${r.name === name ? 'border-[#087f73] bg-[#e6f4f0]' : 'border-[#dde7e4] bg-white hover:border-[#9fd0c5]'}`}>
              <span className="flex items-center gap-1.5 font-semibold text-[#17322d]"><Table2 aria-hidden="true" className="h-4 w-4 text-[#087f73]" /> {r.title}</span>
              <span className="mt-1 block text-xs leading-snug text-[#4d6660]">{r.description}</span>
            </button>
          ))}
        </div>
      )}

      {current && (
        <section aria-label="Filters" className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#dce9e4] bg-white p-4">
          {(options?.states.length || 0) > 1 && (
            <FilterSelect id="rf-state" label="State" value={f.state} onChange={(v) => set({ state: v, lga: '', facility: '' })}>
              <option value="">All states</option>
              {options.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </FilterSelect>
          )}
          {lgas.length > 1 && (
            <FilterSelect id="rf-lga" label="LGA" value={f.lga} onChange={(v) => set({ lga: v, facility: '' })}>
              <option value="">All LGAs</option>
              {lgas.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </FilterSelect>
          )}
          {facilities.length > 1 && (
            <FilterSelect id="rf-facility" label="Facility" value={f.facility} onChange={(v) => set({ facility: v })}>
              <option value="">All facilities</option>
              {facilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </FilterSelect>
          )}
          {timeFilter && (
            <>
              <FilterSelect id="rf-year" label={name === 'recommendations' ? 'Year made' : 'Year the plan started'} value={f.year} onChange={(v) => set({ year: v, quarter: v ? f.quarter : '' })}>
                <option value="">All years</option>
                {(options?.years || []).map((y) => <option key={y} value={y}>{y}</option>)}
              </FilterSelect>
              <FilterSelect id="rf-quarter" label="Quarter" value={f.quarter} onChange={(v) => set({ quarter: v })} disabled={!f.year}>
                <option value="">{f.year ? 'Whole year' : 'Pick a year first'}</option>
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>Q{n}</option>)}
              </FilterSelect>
            </>
          )}
        </section>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {current && (
        <section aria-labelledby="report-title" className="space-y-3 rounded-2xl border border-[#dce9e4] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="report-title" className="text-lg font-semibold text-[#123f3a]">{current.title}</h3>
              <p className="text-sm text-[#65857e]">
                {data ? `${data.rows.length} ${data.rows.length === 1 ? 'row' : 'rows'}` : 'Loading…'}
                {filterText ? ` · ${filterText}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[['xlsx', 'Excel', FileSpreadsheet], ['csv', 'CSV', Download], ['pdf', 'PDF', FileText]].map(([format, label, Icon]) => (
                <button key={format} type="button" disabled={!data || Boolean(busy)} onClick={() => download(format)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#9fd0c5] bg-[#e6f4f0] px-3.5 py-2 text-sm font-semibold text-[#064b3e] hover:bg-[#d9efe9] disabled:opacity-60">
                  <Icon aria-hidden="true" className="h-4 w-4" /> {busy === format ? 'Preparing…' : label}
                </button>
              ))}
            </div>
          </div>
          {message && <p role="status" className="text-sm text-[#064b3e]">{message}</p>}
          {data && (data.rows.length ? (
            <div className="overflow-x-auto rounded-lg border border-[#eaf0ee]">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                    {data.columns.map((c) => <th key={c.key} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                    <tr key={i} className="border-t border-[#eaf0ee] align-top">
                      {data.columns.map((c) => (
                        <td key={c.key} className={`px-3 py-2 ${typeof row[c.key] === 'number' ? 'text-right' : ''} ${['title', 'objective', 'expected_output'].includes(c.key) ? 'min-w-[16rem]' : 'whitespace-nowrap'}`}>
                          {row[c.key] === '' || row[c.key] == null ? <span className="text-[#9fb3ad]">–</span> : String(row[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-[#65857e]">No rows for these filters.</p>
          ))}
          {data && data.rows.length > PREVIEW_ROWS && (
            <p className="text-xs text-[#65857e]">Showing the first {PREVIEW_ROWS} rows. The download has all {data.rows.length}.</p>
          )}
        </section>
      )}
    </div>
  );
}
