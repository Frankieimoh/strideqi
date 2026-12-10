import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import FacilityPanel from './FacilityPanel.jsx';
import { LOCATION, ui } from './shared.js';

// Org units tab (option A, agreed 10 December 2026). The tree on the left,
// from the viewer's own place down; the chosen place on the right, with what
// can be done there: a state is switched on or off and imported (Super
// Administrator), an LGA lists its facilities and takes a new one, a facility
// opens the same panel as the Facilities tab. The server checks every action.

const muted = 'text-xs text-[#4d6660]';

function Branch({ api, unit, depth, selected, onSelect, openIds, toggle, reloadKey }) {
  const open = openIds.has(unit.id);
  // Kept with the reload it belongs to, so a change elsewhere fetches again.
  const [loaded, setLoaded] = useState({ key: null, units: null });
  const children = loaded.key === reloadKey ? loaded.units : null;
  useEffect(() => {
    if (!open || children) return undefined;
    let active = true;
    api(`/org-units/children?parent=${unit.id}`)
      .then((r) => { if (active) setLoaded({ key: reloadKey, units: r.units }); })
      .catch(() => { if (active) setLoaded({ key: reloadKey, units: [] }); });
    return () => { active = false; };
  }, [api, open, children, unit.id, reloadKey]);

  const isSelected = selected === unit.id;
  const off = unit.level_code === 'state' && unit.state_active === false;
  return (
    <li>
      <div className={`flex items-center gap-1 rounded-lg py-1.5 pr-2 text-sm ${isSelected ? 'bg-[#e6f4f0] font-semibold text-[#064b3e] ring-2 ring-[#087f73]' : 'text-[#17322d] hover:bg-[#f3f8f6]'}`}
        style={{ paddingLeft: `${depth * 18 + 4}px` }}>
        {unit.child_count > 0 ? (
          <button type="button" onClick={() => toggle(unit.id)} aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${unit.name}`}
            className="rounded p-0.5 text-[#4d6660] hover:bg-white">
            {open ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
          </button>
        ) : <span className="w-5" />}
        <button type="button" onClick={() => onSelect(unit.id)} aria-current={isSelected ? 'true' : undefined} className="flex-1 text-left">
          {unit.name}
          <span className={`${muted} ml-2 font-normal`}>
            {unit.level_name}{unit.child_count > 0 ? ` · ${unit.child_count}` : ''}{!unit.is_open ? ' · closed' : ''}
          </span>
          {off && <span className="ml-2 rounded-full bg-[#eef1f0] px-2 py-0.5 text-[11px] font-semibold text-[#3f4f4b]">Switched off</span>}
        </button>
      </div>
      {open && (
        children === null
          ? <p className={muted} style={{ paddingLeft: `${(depth + 1) * 18 + 28}px` }}>Loading…</p>
          : (
            <ul>
              {children.map((c) => (
                <Branch key={c.id} api={api} unit={c} depth={depth + 1} selected={selected} onSelect={onSelect}
                  openIds={openIds} toggle={toggle} reloadKey={reloadKey} />
              ))}
            </ul>
          )
      )}
    </li>
  );
}

export default function OrgUnitsTab({ api, overview, unitId, onSelect, onDone, onImport, onFacilities, reloadKey }) {
  const [roots, setRoots] = useState(null);
  const [openIds, setOpenIds] = useState(new Set());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ q: '', units: [] });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api('/org-units/children')
      .then((c) => {
        if (!active) return;
        setRoots(c.units);
        setOpenIds((prev) => new Set([...prev, ...c.units.map((u) => u.id)]));
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reloadKey]);

  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      api(`/org-units/search?q=${encodeURIComponent(q)}`)
        .then((r) => { if (active) setResults({ q, units: r.units }); })
        .catch(() => { if (active) setResults({ q, units: [] }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [api, q]);
  // null: show the tree. Otherwise the search answer (empty while it loads).
  const found = q.length < 2 ? null : results.q === q ? results.units : [];

  const toggle = (id) => setOpenIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Opening a place from a link or a search opens the branches above it.
  const reveal = useCallback((ids) => setOpenIds((prev) => (ids.every((id) => prev.has(id)) ? prev : new Set([...prev, ...ids]))), []);
  const selected = unitId || roots?.[0]?.id || null;

  if (error) return <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;

  return (
    <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-start">
      <section aria-label="Places" className="rounded-xl border border-[#e3ebe9] p-3 lg:w-[360px] lg:flex-none">
        <label className={ui.label}>Find a place
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-[#4a6660]" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="State, LGA or facility" className={`${ui.field} pl-9`} />
          </span>
        </label>
        <div className="mt-3 max-h-[640px] overflow-y-auto">
          {found ? (
            <ul className="space-y-1">
              {found.length === 0 && <li className={muted}>{results.q === q ? 'No place matches.' : 'Searching…'}</li>}
              {found.map((u) => (
                <li key={u.id}>
                  <button type="button" onClick={() => { onSelect(u.id); setQuery(''); }}
                    className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[#f3f8f6]">
                    {u.name} <span className={`${muted} font-normal`}>{u.level_name}{u.path ? ` · ${u.path}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : roots === null ? <p className={muted}>Loading…</p> : (
            <ul>
              {roots.map((r) => (
                <Branch key={r.id} api={api} unit={r} depth={0} selected={selected} onSelect={onSelect}
                  openIds={openIds} toggle={toggle} reloadKey={reloadKey} />
              ))}
            </ul>
          )}
        </div>
      </section>
      <section aria-label="Chosen place" className="min-w-0 flex-1">
        {selected
          ? <UnitPanel key={`${selected}-${reloadKey}`} api={api} unitId={selected} overview={overview} onReveal={reveal}
              onSelect={onSelect} onDone={onDone} onImport={onImport} onFacilities={onFacilities} />
          : <p className={muted}>Choose a place to see it.</p>}
      </section>
    </div>
  );
}

function UnitPanel({ api, unitId, overview, onReveal, onSelect, onDone, onImport, onFacilities }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [facility, setFacility] = useState(null); // facility id, or 'new'

  useEffect(() => {
    let active = true;
    api(`/org-units/${unitId}`)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        onReveal(d.path.map((p) => p.id));
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, unitId, onReveal]);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!detail) return <p className={muted}>Loading…</p>;

  const { unit, path, people, plans, below, attention, can } = detail;
  const level = unit.level_code;
  const state = level === 'state' ? overview.states.find((s) => s.id === unit.record_id) : null;
  const done = (text) => { setFacility(null); onDone(text); };
  const area = level === 'state' ? { state: unit.record_id } : level === 'lga' ? { lga: unit.record_id } : null;

  return (
    <div className="space-y-4">
      <div>
        {path.length > 0 && (
          <nav aria-label="Where this is" className={muted}>
            {path.map((p) => (
              <span key={p.id}><button type="button" onClick={() => onSelect(p.id)} className="underline-offset-2 hover:underline">{p.name}</button> › </span>
            ))}
            <span className="font-semibold text-[#17322d]">{unit.name}</span>
          </nav>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-bold text-[#17322d]">
            {unit.name}
            <span className="ml-2 rounded-full bg-[#e6f4f0] px-2 py-0.5 align-middle text-xs font-semibold text-[#064b3e]">{unit.level_name}</span>
            {state && !state.is_active && <span className="ml-2 rounded-full bg-[#eef1f0] px-2 py-0.5 align-middle text-xs font-semibold text-[#3f4f4b]">Switched off</span>}
            {!unit.is_open && <span className="ml-2 rounded-full bg-[#fff1d9] px-2 py-0.5 align-middle text-xs font-semibold text-[#8a4b08]">Closed</span>}
          </h3>
          {level === 'lga' && can.edit_facilities && (
            <button type="button" onClick={() => setFacility('new')} className={ui.primary}><Plus aria-hidden="true" className="h-4 w-4" /> Add a facility in {unit.name}</button>
          )}
          {level === 'facility' && unit.record_id && (
            <button type="button" onClick={() => setFacility(unit.record_id)} className={ui.primary}>
              {can.edit_facilities && unit.is_open ? 'Edit details' : 'View details'}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Box label="Open CQI plans" value={plans.open} note={`of ${plans.total} here and below`} />
        {below.filter((b) => b.code !== 'facility').map((b) => <Box key={b.code} label={b.plural_name} value={b.n} note="below this place" />)}
        {level !== 'facility' && <Box label="Without a Focal Person" value={attention.without_focal} note={`of ${attention.facilities} open facilities`} warn={attention.without_focal > 0} />}
        {level !== 'facility' && <Box label="Without a location" value={attention.without_location} note={`${attention.without_code} without an NHFR code`} warn={attention.without_location > 0} />}
      </div>

      {area && (attention.without_location > 0 || attention.without_code > 0) && (
        <p className="text-sm">
          <button type="button" onClick={() => onFacilities(area)} className="font-semibold text-[#087f73] underline-offset-2 hover:underline">
            Fix missing NHFR codes and locations here in the Facilities tab
          </button>
        </p>
      )}

      <People people={people} level={level} />

      {level === 'national' && can.manage_states && <AddState api={api} onDone={onDone} />}
      {state && can.manage_states && <StateActions api={api} state={state} onDone={onDone} onImport={onImport} />}
      {level === 'lga' && unit.record_id && <LgaFacilities api={api} lgaId={unit.record_id} onOpen={setFacility} />}
      {level === 'facility' && unit.record_id && <FacilitySummary api={api} facilityId={unit.record_id} />}

      {facility && (
        <FacilityPanel key={facility} api={api} facilityId={facility === 'new' ? null : facility} initialLgaId={level === 'lga' ? unit.record_id : ''}
          lgas={overview.lgas} editStates={overview.viewer.edit_states} onClose={() => setFacility(null)} onDone={done} />
      )}
    </div>
  );
}

function Box({ label, value, note, warn }) {
  return (
    <div className={`rounded-xl border bg-[#f8fbfa] px-3 py-2.5 ${warn ? 'border-[#f1d6a4]' : 'border-[#e3ebe9]'}`}>
      <p className="text-xs text-[#4d6660]">{label}</p>
      <p className={`text-xl font-bold ${warn ? 'text-[#8a4b08]' : 'text-[#17322d]'}`}>{value}</p>
      <p className={muted}>{note}</p>
    </div>
  );
}

function People({ people, level }) {
  const focalMissing = level === 'facility' && !people.some((p) => p.code === 'facility_focal');
  return (
    <div className="rounded-xl border border-[#e3ebe9] p-3 text-sm">
      <p className="font-semibold text-[#17322d]">People here</p>
      {people.length === 0 && <p className={muted}>Nobody has a role at this place itself.</p>}
      <ul className="mt-1 space-y-0.5 text-[#2e4a44]">
        {people.map((p) => (
          <li key={p.code}>{p.role}: <strong>{p.names.join(', ')}</strong>{p.count > p.names.length ? ` and ${p.count - p.names.length} more` : ''}</li>
        ))}
      </ul>
      {focalMissing && <p className="mt-1 font-semibold text-[#8a4b08]">No Focal Person yet.</p>}
      <Link to="/users" className="mt-1 inline-block text-sm font-semibold text-[#087f73] underline-offset-2 hover:underline">
        {focalMissing ? 'Assign one in Users' : 'Open Users'}
      </Link>
    </div>
  );
}

function LgaFacilities({ api, lgaId, onOpen }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api(`/locations/facilities?lgaId=${lgaId}&pageSize=500&status=all`)
      .then((d) => { if (active) setRows(d.rows); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, lgaId]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!rows) return <p className={muted}>Loading facilities…</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-[#cddcd7]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">Facilities in this LGA</caption>
        <thead className="bg-[#f7faf9] text-xs uppercase tracking-wide text-[#2e4a44]">
          <tr>
            <th scope="col" className="px-3 py-2">Facility</th>
            <th scope="col" className="px-3 py-2">Location</th>
            <th scope="col" className="px-3 py-2">Focal Person</th>
            <th scope="col" className="px-3 py-2">Open plans</th>
            <th scope="col" className="px-3 py-2"><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.id} className="border-t border-[#e0e9e6]">
              <td className="px-3 py-2.5">
                <p className="font-semibold text-[#17322d]">{f.name}{!f.is_active && <span className="ml-2 text-xs font-normal text-[#8a4b08]">closed</span>}</p>
                <p className={muted}>{f.nhfr_code ? `NHFR ${f.nhfr_code}` : 'No NHFR code'}</p>
              </td>
              <td className="px-3 py-2.5"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${LOCATION[f.location].cls}`}>{LOCATION[f.location].label}</span></td>
              <td className={`px-3 py-2.5 ${f.focal ? '' : 'font-semibold text-[#8a4b08]'}`}>{f.focal || 'None'}</td>
              <td className="px-3 py-2.5">{f.open_plans}</td>
              <td className="px-3 py-2.5 text-right">
                <button type="button" onClick={() => onOpen(f.id)} aria-label={`${f.can_edit && f.is_active ? 'Edit' : 'View'} ${f.name}`} className={ui.outline}>
                  {f.can_edit && f.is_active ? 'Edit' : 'View'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="p-4 text-center text-sm text-[#4d6660]">No facilities in this LGA yet.</p>}
    </div>
  );
}

function FacilitySummary({ api, facilityId }) {
  const [f, setF] = useState(null);
  useEffect(() => {
    let active = true;
    api(`/locations/facilities/${facilityId}`).then((d) => { if (active) setF(d); }).catch(() => {});
    return () => { active = false; };
  }, [api, facilityId]);
  if (!f) return null;
  return (
    <dl className="grid gap-x-6 gap-y-2 rounded-xl border border-[#e3ebe9] p-3 text-sm sm:grid-cols-2">
      <div><dt className={muted}>NHFR code</dt><dd>{f.nhfr_code || 'None yet'}</dd></div>
      <div><dt className={muted}>Type</dt><dd>{f.facility_type || 'Not given'}</dd></div>
      <div><dt className={muted}>Location</dt><dd><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${LOCATION[f.location].cls}`}>{LOCATION[f.location].label}</span></dd></div>
      <div><dt className={muted}>Team members</dt><dd>{f.team}</dd></div>
    </dl>
  );
}

// ---------- State actions (Super Administrator), moved from the States tab ----------

function StateActions({ api, state: s, onDone, onImport }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function toggle() {
    setBusy(true); setError('');
    try {
      const r = await api(`/locations/states/${s.id}/switch`, { method: 'POST', body: JSON.stringify({ on: !s.is_active }) });
      onDone(r.message);
    } catch (e) { setError(e.message); setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-xl border border-[#e3ebe9] p-3 text-sm">
      <p className="font-semibold text-[#17322d]">State setup <span className="font-normal text-[#4d6660]">· code {s.code}</span></p>
      <p className="text-[#2e4a44]">
        {s.is_active ? 'Switched on: staff can choose this state when they register.' : s.lgas ? 'Switched off: hidden from registration, new plans and moves.' : 'Import its LGAs and facilities, then switch it on.'}
        {' '}Switching off never deletes anything.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setConfirm(true); setError(''); }} className={s.is_active ? ui.danger : ui.primary}>{s.is_active ? 'Switch off' : 'Switch on'}</button>
        <button type="button" onClick={() => onImport(s.id)} className={ui.secondary}>{s.lgas ? 'Import more facilities' : 'Import LGAs and facilities'}</button>
      </div>
      {confirm && (
        <div className={`space-y-3 rounded-xl border-2 bg-white p-4 ${s.is_active ? 'border-[#c45a4a]' : 'border-[#087f73]'}`}>
          <p className="font-bold text-[#17322d]">{s.is_active ? `Switch off ${s.name}?` : `Switch on ${s.name}?`}</p>
          {s.is_active ? (
            <p className="text-[#2e4a44]">New registrations, new plans and moves into {s.name} stop. Everyone already working there keeps their account and is told in-app. You can switch it back on at any time.</p>
          ) : (
            <ul className="space-y-1">
              <Check ok={s.lgas > 0 && s.facilities > 0} text={s.lgas ? `LGAs and facilities are in (${s.lgas} LGAs, ${s.facilities} facilities).` : 'No LGAs or facilities yet. Import them first; switching on is refused until then.'} />
              <Check ok={Boolean(s.coordinators)} text={s.coordinators ? `State CQI Coordinator: ${s.coordinators}.` : `No State CQI Coordinator yet. Until you appoint one, new registrations for ${s.name} come to you.`} />
              <Check ok text={`Plan references for this state start with CQI-${s.code}.`} />
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={toggle} className={s.is_active ? ui.danger : ui.primary}>{s.is_active ? `Switch off ${s.name}` : `Switch on ${s.name}`}</button>
            <button type="button" onClick={() => setConfirm(false)} className={ui.secondary}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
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

function AddState({ api, onDone }) {
  const [form, setForm] = useState({ name: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add() {
    setBusy(true); setError('');
    try {
      const r = await api('/locations/states', { method: 'POST', body: JSON.stringify({ name: form.name.trim(), code: form.code.trim() }) });
      setForm({ name: '', code: '' });
      onDone(r.message);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2.5 rounded-xl border border-dashed border-[#9fb5af] p-3 text-sm">
      <p className="font-semibold text-[#17322d]">Add a state</p>
      <p className="text-[#4d6660]">The code goes into every plan reference, for example CQI-LA-2026-00001, and cannot change once plans exist. A new state starts switched off.</p>
      <div className="grid max-w-md grid-cols-[2fr_1fr] gap-2">
        <label className={ui.label}>State name<input value={form.name} onChange={(e) => setForm((x) => ({ ...x, name: e.target.value }))} className={ui.field} placeholder="Lagos" /></label>
        <label className={ui.label}>Code<input value={form.code} maxLength={3} onChange={(e) => setForm((x) => ({ ...x, code: e.target.value.toUpperCase() }))} className={ui.field} placeholder="LA" /></label>
      </div>
      <button type="button" disabled={busy || form.name.trim().length < 3 || form.code.trim().length < 2} onClick={add} className={ui.primary}>Add state (switched off)</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
