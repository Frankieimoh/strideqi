import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapPin, Search } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { downloadCsv } from '../lib/sheets.js';
import FacilityPanel from '../components/locations/FacilityPanel.jsx';
import Worklist from '../components/locations/Worklist.jsx';
import ImportTab from '../components/locations/ImportTab.jsx';
import OrgUnitsTab from '../components/locations/OrgUnitsTab.jsx';
import { LOCATION, ui } from '../components/locations/shared.js';

const FacilityMap = lazy(() => import('../components/locations/FacilityMap.jsx'));

// States, LGAs and health facilities.
export default function Locations({ token, onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [importState, setImportState] = useState('');

  useEffect(() => {
    let active = true;
    api('/locations/overview').then((o) => { if (active) setOverview(o); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, reloadKey]);

  const isSuper = Boolean(overview?.viewer.super);
  const canEdit = Boolean(overview?.viewer.can_edit);
  const tabs = [
    ...(isSuper ? [['states', 'States'], ['orgunits', 'Org units']] : []),
    ['facilities', 'Facilities'],
    ['map', 'Map'],
    ...(isSuper ? [['import', 'Import']] : [])
  ];
  const requested = params.get('tab');
  const tab = tabs.some(([id]) => id === requested) ? requested : (isSuper ? 'states' : 'facilities');
  const go = (id, extra = {}) => {
    const next = new URLSearchParams();
    next.set('tab', id);
    for (const [k, v] of Object.entries(extra)) if (v) next.set(k, v);
    setParams(next);
  };
  const done = (text) => { setMessage(text); setReloadKey((k) => k + 1); };

  if (error && !overview) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!overview) return <p className="text-sm text-[#4d6660]">Loading…</p>;

  const t = overview.tiles;
  const lgaOnly = !isSuper && overview.states.length === 1 && overview.lgas.length < overview.states[0].lgas;
  const scope = isSuper
    ? 'All states (national)'
    : lgaOnly ? `${overview.lgas.map((l) => l.name).join(', ')} LGA` : overview.states.map((s) => s.name).join(', ');
  const note = isSuper
    ? 'States, LGAs and health facilities. You switch states on and off, add new states and import their LGAs and facilities. Coordinators keep their own state’s facility details up to date.'
    : canEdit
      ? 'Facilities in your state. You add facilities, correct names, NHFR codes and types, record locations and mark facilities that have closed. Every change is recorded.'
      : 'Facilities in your area and who leads CQI at each. Read-only: ask the State CQI Coordinator to correct a facility’s details.';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-[#17322d]">Locations</h2>
        <p className="max-w-3xl text-sm text-[#4d6660]">{note}</p>
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#e6f4f0] px-3 py-1 text-xs font-semibold text-[#064b3e]">
          <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> Scope: {scope}
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage('')} className="font-semibold underline-offset-2 hover:underline">Dismiss</button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {isSuper && <Tile label="States switched on" value={`${overview.states.filter((s) => s.is_active).length} of ${overview.states.length}`} note={overview.states.filter((s) => !s.is_active).map((s) => `${s.name} is off`).join(', ') || 'All on'} />}
        <Tile label="LGAs" value={t.lgas} note={isSuper ? 'Fixed once imported' : 'Set by the Super Administrator'} />
        <Tile label="Facilities" value={t.facilities} note={t.closed ? `${t.closed} closed, history kept` : 'All open'} />
        {!isSuper && <Tile label="Without a Focal Person" value={t.without_focal} note="Assign one in Users" warn={t.without_focal > 0} />}
        <Tile label="Without a location" value={t.without_location} note={`${t.grid3} GRID3 provisional, ${t.verified} field verified`} warn={t.without_location > 0} />
      </div>

      <div className={ui.card}>
        <div role="tablist" aria-label="Locations views" className="flex flex-wrap gap-1 border-b border-[#cddcd7] px-4">
          {tabs.map(([id, text]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setMessage(''); go(id); }}
              className={`border-b-[3px] px-3 py-3 text-sm font-semibold ${tab === id ? 'border-[#087f73] text-[#087f73]' : 'border-transparent text-[#4d6660] hover:text-[#17322d]'}`}>
              {text}
            </button>
          ))}
        </div>
        {tab === 'states' && <StatesTab api={api} states={overview.states} onDone={done} onImport={(id) => { setImportState(id); go('import'); }} />}
        {tab === 'facilities' && (
          <FacilitiesTab key={reloadKey} api={api} overview={overview} params={params} setParams={setParams} onDone={done} onChanged={() => setReloadKey((k) => k + 1)}
            onLoadGrid3={isSuper ? () => go('import') : null} />
        )}
        {tab === 'map' && (
          <Suspense fallback={<p className="p-4 text-sm text-[#4d6660]">Loading the map…</p>}>
            <FacilityMap api={api} states={overview.states} lgas={overview.lgas} showState={isSuper || overview.states.length > 1}
              stateId={params.get('state') || ''} lgaId={params.get('lga') || ''} colour={params.get('colour') || 'focal'}
              onFilter={(change) => {
                const next = new URLSearchParams(params);
                for (const [k, val] of Object.entries(change)) { if (val) next.set(k, val); else next.delete(k); }
                setParams(next);
              }}
              onShowMissing={canEdit ? () => go('facilities', { work: 'location', state: params.get('state'), lga: params.get('lga') }) : null} />
          </Suspense>
        )}
        {tab === 'orgunits' && <OrgUnitsTab api={api} />}
        {tab === 'import' && <ImportTab api={api} states={overview.states} grid3={overview.grid3} initialStateId={importState} onDone={done} />}
      </div>
    </div>
  );
}

function Tile({ label, value, note, warn }) {
  return (
    <div className={`rounded-xl border bg-white p-4 ${warn ? 'border-[#f1d6a4]' : 'border-[#cddcd7]'}`}>
      <p className="text-sm text-[#4d6660]">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${warn ? 'text-[#8a4b08]' : 'text-[#17322d]'}`}>{value}</p>
      <p className="mt-0.5 text-xs text-[#4d6660]">{note}</p>
    </div>
  );
}

// ---------- States (Super Administrator) ----------

function StatesTab({ api, states, onDone, onImport }) {
  const [confirm, setConfirm] = useState(null);
  const [form, setForm] = useState({ name: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function call(path, body, after) {
    setBusy(true);
    setError('');
    try {
      const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
      after?.();
      onDone(r.message);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const s = states.find((x) => x.id === confirm);
  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-[#4d6660]">A state that is switched off is hidden from registration, new plans and moves. Switching it off never deletes anything: its users, plans and history stay. LGAs come in with the import and stay fixed; only you can change them.</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {states.map((st) => (
          <div key={st.id} className={`space-y-2.5 rounded-xl border p-4 ${st.is_active ? 'border-[#cddcd7] bg-white' : 'border-[#b4c9c3] bg-[#f7faf9]'}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-base font-bold text-[#17322d]">{st.name} <span className="text-sm font-semibold text-[#4d6660]">· code {st.code}</span></p>
                <p className="text-sm text-[#4d6660]">{st.lgas ? `${st.lgas} LGAs · ${st.facilities} facilities` : 'No LGAs or facilities yet'}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${st.is_active ? 'bg-[#e6f4f0] text-[#064b3e]' : 'bg-[#eef1f0] text-[#3f4f4b]'}`}>{st.is_active ? 'On' : 'Off'}</span>
            </div>
            <p className={`text-sm ${st.coordinators ? 'text-[#2e4a44]' : 'font-semibold text-[#8a4b08]'}`}>{st.coordinators ? `State CQI Coordinator: ${st.coordinators}` : 'No State CQI Coordinator yet'}</p>
            <p className="text-sm text-[#2e4a44]">{st.is_active ? 'Staff can choose this state when they register.' : st.lgas ? 'Hidden from registration. Staff cannot choose it yet.' : 'Import its LGAs and facilities, then switch it on.'}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setConfirm(st.id); setError(''); }} className={st.is_active ? ui.danger : ui.primary}>{st.is_active ? 'Switch off' : 'Switch on'}</button>
              <button type="button" onClick={() => onImport(st.id)} className={ui.secondary}>{st.lgas ? 'Import more facilities' : 'Import LGAs and facilities'}</button>
            </div>
          </div>
        ))}
        <div className="space-y-2.5 rounded-xl border border-dashed border-[#9fb5af] p-4">
          <p className="text-base font-bold text-[#17322d]">Add a state</p>
          <p className="text-sm text-[#4d6660]">The code goes into every plan reference, for example CQI-LA-2026-00001, and cannot change once plans exist.</p>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <label className={ui.label}>State name<input value={form.name} onChange={(e) => setForm((x) => ({ ...x, name: e.target.value }))} className={ui.field} placeholder="Lagos" /></label>
            <label className={ui.label}>Code<input value={form.code} maxLength={3} onChange={(e) => setForm((x) => ({ ...x, code: e.target.value.toUpperCase() }))} className={ui.field} placeholder="LA" /></label>
          </div>
          <button type="button" disabled={busy || form.name.trim().length < 3 || form.code.trim().length < 2} onClick={() => call('/locations/states', { name: form.name.trim(), code: form.code.trim() }, () => setForm({ name: '', code: '' }))} className={ui.primary}>Add state (switched off)</button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {s && (
        <section aria-labelledby="switch-title" className={`space-y-3 rounded-xl border-2 bg-white p-5 ${s.is_active ? 'border-[#c45a4a]' : 'border-[#087f73]'}`}>
          <h2 id="switch-title" className="text-lg font-bold text-[#17322d]">{s.is_active ? `Switch off ${s.name}?` : `Switch on ${s.name}?`}</h2>
          {s.is_active ? (
            <p className="text-sm text-[#2e4a44]">New registrations, new plans and moves into {s.name} stop. Everyone already working there keeps their account and is told in-app. Nothing is deleted, and you can switch it back on at any time.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              <Check ok={s.lgas > 0 && s.facilities > 0} text={s.lgas ? `LGAs and facilities are in (${s.lgas} LGAs, ${s.facilities} facilities).` : 'No LGAs or facilities yet. Import them first; switching on is refused until then.'} />
              <Check ok={Boolean(s.coordinators)} text={s.coordinators ? `State CQI Coordinator: ${s.coordinators}.` : `No State CQI Coordinator yet. Until you appoint one, new registrations for ${s.name} come to you.`} />
              <Check ok text={`Plan references for this state start with CQI-${s.code}.`} />
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => call(`/locations/states/${s.id}/switch`, { on: !s.is_active }, () => setConfirm(null))} className={s.is_active ? ui.danger : ui.primary}>
              {s.is_active ? `Switch off ${s.name}` : `Switch on ${s.name}`}
            </button>
            <button type="button" onClick={() => setConfirm(null)} className={ui.secondary}>Cancel</button>
          </div>
        </section>
      )}
    </div>
  );
}

function Check({ ok, text }) {
  return (
    <li className="flex gap-3">
      <span className={`min-w-[64px] font-bold ${ok ? 'text-[#064b3e]' : 'text-[#8a4b08]'}`}>{ok ? 'Done' : 'Missing'}</span>
      <span className="text-[#2e4a44]">{text}</span>
    </li>
  );
}

// ---------- Facilities ----------

function FacilitiesTab({ api, overview, params, setParams, onDone, onChanged, onLoadGrid3 }) {
  const v = overview.viewer;
  const stateId = params.get('state') || '';
  const lgaId = params.get('lga') || '';
  const status = params.get('status') || 'active';
  const work = params.get('work') || '';
  const [q, setQ] = useState(params.get('q') || '');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null); // facility id, or 'new'

  const setParam = (k, val) => {
    const next = new URLSearchParams(params);
    if (val) next.set(k, val); else next.delete(k);
    if (k === 'state') next.delete('lga');
    setParams(next);
    setPage(1);
  };

  const load = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), status });
    if (stateId) qs.set('stateId', stateId);
    if (lgaId) qs.set('lgaId', lgaId);
    if (q.trim()) qs.set('q', q.trim());
    return api(`/locations/facilities?${qs}`).then(setData).catch((e) => setError(e.message));
  }, [api, page, pageSize, status, stateId, lgaId, q]);

  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
  }, [load]);

  const showState = v.super || overview.states.length > 1;
  const lgaOptions = overview.lgas.filter((l) => !stateId || l.state_id === stateId);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const t = overview.tiles;

  async function exportCsv() {
    const all = [];
    for (let p = 1; p < 100; p += 1) {
      const qs = new URLSearchParams({ page: String(p), pageSize: '500', status });
      if (stateId) qs.set('stateId', stateId);
      if (lgaId) qs.set('lgaId', lgaId);
      if (q.trim()) qs.set('q', q.trim());
      const r = await api(`/locations/facilities?${qs}`);
      all.push(...r.rows);
      if (all.length >= r.total) break;
    }
    downloadCsv('StrideQI_facilities.csv',
      ['State', 'LGA', 'Facility', 'Facility type', 'NHFR Code', 'Latitude', 'Longitude', 'Coordinate Source', 'Focal Person', 'Team members', 'Open CQI plans', 'Status'],
      all.map((f) => [f.state_name, f.lga_name, f.name, f.facility_type, f.nhfr_code, f.latitude, f.longitude, f.coordinate_source, f.focal, f.team, f.open_plans, f.is_active ? 'Open' : 'Closed']));
  }

  return (
    <div className="space-y-4 p-4">
      {v.can_edit && !work && (t.without_code > 0 || t.without_location > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#f1d6a4] bg-[#fffaf1] p-3">
          <div>
            <p className="font-semibold text-[#6b3a06]">{t.without_code} {t.without_code === 1 ? 'facility has' : 'facilities have'} no NHFR code and {t.without_location} no location.</p>
            <p className="text-sm text-[#6b3a06]">Open a worklist of just those facilities and fill in the NHFR code and coordinates, row by row, with help from GRID3.</p>
          </div>
          <button type="button" onClick={() => setParam('work', 'any')} className={ui.primary}>Fill in missing details</button>
        </div>
      )}
      {work && (
        <Worklist api={api} stateId={stateId} lgaId={lgaId} grid3Rows={overview.grid3?.rows || 0} onLoadGrid3={onLoadGrid3} initialFilter={['any', 'code', 'location'].includes(work) ? work : 'any'}
          onClose={() => { setParam('work', ''); onChanged(); }} onChanged={() => load()} />
      )}

      <div className="flex flex-wrap items-end gap-3">
        {showState && (
          <label className={ui.label}>State
            <select value={stateId} onChange={(e) => setParam('state', e.target.value)} className={ui.field}>
              <option value="">All states</option>
              {overview.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {lgaOptions.length > 1 && (
          <label className={ui.label}>LGA
            <select value={lgaId} onChange={(e) => setParam('lga', e.target.value)} className={ui.field}>
              <option value="">All LGAs</option>
              {lgaOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        )}
        <label className={`${ui.label} min-w-[220px] flex-1`}>Search
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-[#4a6660]" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Facility name or NHFR code" className={`${ui.field} pl-9`} />
          </span>
        </label>
        <label className={ui.label}>Status
          <select value={status} onChange={(e) => setParam('status', e.target.value === 'active' ? '' : e.target.value)} className={ui.field}>
            <option value="active">Open</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-2 pb-0.5">
          {v.can_edit && <button type="button" onClick={() => setOpen('new')} className={ui.primary}>Add facility</button>}
          <button type="button" onClick={() => exportCsv().catch((e) => setError(e.message))} className={ui.secondary}>Export (CSV)</button>
        </div>
      </div>

      {open && (
        <FacilityPanel key={open} api={api} facilityId={open === 'new' ? null : open} lgas={overview.lgas} editStates={v.edit_states}
          onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); onDone(text); }} />
      )}

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="overflow-x-auto rounded-lg border border-[#cddcd7]">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead className="bg-[#f7faf9] text-xs uppercase tracking-wide text-[#2e4a44]">
            <tr>
              <th scope="col" className="px-3.5 py-2.5">Facility</th>
              <th scope="col" className="px-3.5 py-2.5">LGA</th>
              <th scope="col" className="px-3.5 py-2.5">Location</th>
              <th scope="col" className="px-3.5 py-2.5">Focal Person</th>
              <th scope="col" className="px-3.5 py-2.5">Open plans</th>
              <th scope="col" className="px-3.5 py-2.5">Status</th>
              <th scope="col" className="px-3.5 py-2.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((f) => (
              <tr key={f.id} className="border-t border-[#e0e9e6]">
                <td className="px-3.5 py-3">
                  <p className="font-semibold text-[#17322d]">{f.name}</p>
                  <p className="text-xs text-[#4d6660]">{f.nhfr_code ? `NHFR ${f.nhfr_code}` : 'No NHFR code'}{f.facility_type ? ` · ${f.facility_type}` : ''}</p>
                </td>
                <td className="px-3.5 py-3">
                  <p>{f.lga_name}</p>
                  <p className="text-xs text-[#4d6660]">{f.state_name}</p>
                </td>
                <td className="px-3.5 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${LOCATION[f.location].cls}`}>{LOCATION[f.location].label}</span></td>
                <td className={`px-3.5 py-3 ${f.focal ? 'text-[#17322d]' : 'font-semibold text-[#8a4b08]'}`}>{f.focal || 'No Focal Person'}</td>
                <td className="px-3.5 py-3">{f.open_plans}</td>
                <td className="px-3.5 py-3">{f.is_active ? (f.state_active ? 'Open' : 'State off') : 'Closed'}</td>
                <td className="px-3.5 py-3 text-right">
                  <button type="button" onClick={() => setOpen(f.id)} aria-label={`${f.can_edit && f.is_active ? 'Edit' : 'View'} ${f.name}`} className={ui.outline}>{f.can_edit && f.is_active ? 'Edit' : 'View'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.rows.length === 0 && <p className="p-6 text-center text-sm text-[#4d6660]">No facility matches these filters.</p>}
        {!data && !error && <p className="p-6 text-center text-sm text-[#4d6660]">Loading…</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[#4d6660]">
        <span>{total ? `Showing ${(page - 1) * pageSize + 1} to ${Math.min(page * pageSize, total)} of ${total}` : ''}</span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">Rows per page
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="rounded-lg border border-[#b4c9c3] bg-white px-2 py-1.5">
              {[20, 50, 100, 500].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={ui.secondary}>Previous</button>
          <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className={ui.secondary}>Next</button>
        </div>
      </div>
    </div>
  );
}
