import { useCallback, useEffect, useState } from 'react';
import { SOURCES, STRENGTH, ui } from './shared.js';

const FILTERS = [['any', 'Missing anything'], ['code', 'No NHFR code'], ['location', 'No location']];

// Facilities missing an NHFR code or a location, filled in row by row.
// "Look up in GRID3" suggests matches from the GRID3 data loaded in the app.
export default function Worklist({ api, stateId, lgaId, grid3Rows, onLoadGrid3, initialFilter = 'any', onClose, onChanged }) {
  const [filter, setFilter] = useState(initialFilter);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [lookup, setLookup] = useState(null);
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [chosen, setChosen] = useState({});

  const load = useCallback(() => {
    const qs = new URLSearchParams({ missing: filter, page: String(page), pageSize: '20' });
    if (stateId) qs.set('stateId', stateId);
    if (lgaId) qs.set('lgaId', lgaId);
    return api(`/locations/facilities?${qs}`).then(setData).catch((e) => setError(e.message));
  }, [api, filter, page, stateId, lgaId]);

  useEffect(() => { load(); }, [load]);

  async function runLookup() {
    setLooking(true);
    setLookupError('');
    try {
      const qs = new URLSearchParams();
      if (stateId) qs.set('stateId', stateId);
      if (lgaId) qs.set('lgaId', lgaId);
      const r = await api(`/locations/grid3/lookup?${qs}`);
      setLookup({ byId: new Map(r.results.map((x) => [x.facility_id, x])), counts: r.counts });
    } catch (e) {
      setLookupError(e.message);
    } finally {
      setLooking(false);
    }
  }

  const useAllStrong = () => {
    if (!lookup) return;
    const next = { ...chosen };
    for (const [id, r] of lookup.byId) if (r.suggestion?.strength === 'strong') next[id] = 'use';
    setChosen(next);
  };

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 20));
  const usedCount = Object.values(chosen).filter((v) => v === 'use').length;

  return (
    <section aria-labelledby="worklist-title" className={ui.panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="worklist-title" className="text-lg font-bold text-[#17322d]">Facilities missing an NHFR code or a location</h2>
          <p className="mt-1 max-w-4xl text-sm text-[#4d6660]">
            Copy the NHFR code from the registry or the facility, and the coordinates from GRID3 or a visit. Say where the coordinates came from. Each row saves on its own and is recorded in the audit log.
          </p>
        </div>
        <button type="button" onClick={onClose} className={ui.secondary}>Close</button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#dde7e4] bg-[#f7faf9] p-3">
        <div className="min-w-[280px] flex-1">
          <p className="font-semibold text-[#17322d]">{lookup ? 'GRID3 suggestions are shown under each facility' : 'Look up coordinates in GRID3'}</p>
          <p className="mt-0.5 text-sm text-[#4d6660]">
            {lookup
              ? `${lookup.counts.found} of ${lookup.counts.searched} facilities have a possible match, ${lookup.counts.strong} of them strong. Nothing changes until you choose "Use this" and save the row.${usedCount ? ` ${usedCount} chosen.` : ''}`
              : grid3Rows
                ? 'Searches the GRID3 Nigeria health facilities data kept in the app, by name within the same LGA. Where the GRID3 record carries an NHFR code, it is offered too.'
                : onLoadGrid3
                  ? 'GRID3 data is not loaded yet, so there is nothing to look up. Load the GRID3 file once on the Import tab; after that this button works for you and the coordinators.'
                  : 'GRID3 data is not loaded yet, so there is nothing to look up. The Super Administrator loads it once on the Import tab. Until then, type the details in by hand.'}
          </p>
          {lookupError && <p role="alert" className="mt-1 text-sm text-red-700">{lookupError}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {grid3Rows ? (
            <button type="button" disabled={looking} onClick={runLookup} className={ui.primary}>{looking ? 'Looking up…' : lookup ? 'Look up again' : 'Look up in GRID3'}</button>
          ) : onLoadGrid3 ? (
            <button type="button" onClick={onLoadGrid3} className={ui.primary}>Load GRID3 data</button>
          ) : null}
          {lookup && <button type="button" onClick={useAllStrong} className={ui.outline}>Use all strong matches</button>}
        </div>
      </div>

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setPage(1); }}
            className={`min-h-[36px] rounded-full border px-4 text-sm font-semibold ${filter === id ? 'border-[#087f73] bg-[#087f73] text-white' : 'border-[#c9d8d4] bg-white text-[#17322d]'}`}>
            {text}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="overflow-x-auto rounded-lg border border-[#dde7e4]">
        <div className="min-w-[860px]">
          <div className="grid grid-cols-[minmax(180px,2fr)_minmax(130px,1.3fr)_minmax(80px,0.9fr)_minmax(80px,0.9fr)_minmax(110px,1.1fr)_minmax(80px,0.8fr)] gap-2.5 bg-[#f7faf9] px-3.5 py-2.5 text-xs font-bold uppercase tracking-wide text-[#2e4a44]">
            <span>Facility</span><span>NHFR code</span><span>Latitude</span><span>Longitude</span><span>Coordinates from</span><span />
          </div>
          {data?.rows.map((f) => (
            <WorkRow key={f.id} api={api} f={f} result={lookup?.byId.get(f.id)} choice={chosen[f.id]}
              onChoose={(v) => setChosen((c) => ({ ...c, [f.id]: c[f.id] === v ? null : v }))}
              onSaved={() => { onChanged(); }} />
          ))}
          {data && data.rows.length === 0 && <p className="p-6 text-center text-sm text-[#4d6660]">Nothing missing here.</p>}
          {!data && !error && <p className="p-6 text-center text-sm text-[#4d6660]">Loading…</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[#4d6660]">
        <span>{total} {total === 1 ? 'facility' : 'facilities'} · page {page} of {pages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={ui.secondary}>Previous</button>
          <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className={ui.secondary}>Next</button>
        </div>
      </div>
      <p className="text-xs text-[#4d6660]">Checks before saving: the code looks like an NHFR code and is not used by another facility; coordinates are inside Nigeria and near the state's other facilities; a field-verified location is never replaced.</p>
    </section>
  );
}

function WorkRow({ api, f, result, choice, onChoose, onSaved }) {
  const s = result?.suggestion;
  const usable = s && s.strength !== 'shared';
  const using = choice === 'use' && usable;
  // What the user typed; null = not touched. Untouched boxes show the GRID3
  // value once "Use this" is chosen, otherwise what is already recorded.
  const [typed, setTyped] = useState({ code: null, lat: null, lon: null, source: null });
  const fillCode = using && s.fills.code && !f.nhfr_code;
  const fillLoc = using && s.fills.location && f.latitude === null;
  const code = typed.code ?? (fillCode ? s.nhfr_code : f.nhfr_code || '');
  const lat = typed.lat ?? (fillLoc ? String(s.latitude) : String(f.latitude ?? ''));
  const lon = typed.lon ?? (fillLoc ? String(s.longitude) : String(f.longitude ?? ''));
  const source = typed.source ?? 'GRID3 provisional';
  const type = (k) => (e) => setTyped((t) => ({ ...t, [k]: e.target.value }));
  const [state, setState] = useState({ busy: false, saved: false, error: '', far: false });

  async function reject() {
    onChoose('no');
    try { await api('/locations/grid3/reject', { method: 'POST', body: JSON.stringify({ facilityId: f.id, ref: s.ref }) }); } catch { /* the choice still shows */ }
  }

  async function save(confirmFar = false) {
    setState({ busy: true, saved: false, error: '', far: false });
    const body = {
      reason: using ? `Matched to GRID3 record ${s.ref} (${s.name})` : 'Filled in from the missing details list'
    };
    if (code.trim() !== (f.nhfr_code || '')) body.nhfrCode = code.trim() || null;
    if (String(lat) !== String(f.latitude ?? '') || String(lon) !== String(f.longitude ?? '')) {
      body.latitude = lat === '' ? null : lat;
      body.longitude = lon === '' ? null : lon;
      body.coordinateSource = lat === '' ? null : source;
      if (using && s.fills.location && String(lat) === String(s.latitude)) body.grid3Ref = s.ref;
    }
    if (confirmFar) body.confirmFar = true;
    if (Object.keys(body).length === 1) { setState({ busy: false, saved: false, error: 'Type a code or coordinates first.', far: false }); return; }
    try {
      await api(`/locations/facilities/${f.id}`, { method: 'PUT', body: JSON.stringify(body) });
      setState({ busy: false, saved: true, error: '', far: false });
      onSaved();
    } catch (e) {
      setState({ busy: false, saved: false, error: e.message, far: e.data?.code === 'far_from_state' });
    }
  }

  const missing = [!f.nhfr_code ? 'NHFR code' : '', f.latitude === null ? 'location' : ''].filter(Boolean).join(' and ');
  const rowBg = state.saved || using ? 'bg-[#f3faf8]' : choice === 'no' ? 'bg-[#fbf6f5]' : 'bg-white';
  const box = 'min-h-[40px] w-full min-w-0 rounded-lg border border-[#9fb5af] bg-white px-2.5 text-sm';
  return (
    <div className={`border-t border-[#edf2f0] ${rowBg}`}>
      <div className="grid grid-cols-[minmax(180px,2fr)_minmax(130px,1.3fr)_minmax(80px,0.9fr)_minmax(80px,0.9fr)_minmax(110px,1.1fr)_minmax(80px,0.8fr)] items-center gap-2.5 px-3.5 py-2.5">
        <div>
          <p className="font-semibold text-[#17322d]">{f.name}</p>
          <p className={`text-xs ${state.saved ? 'text-[#064b3e]' : state.error ? 'text-red-700' : 'text-[#8a4b08]'}`}>
            {state.saved ? 'Saved' : state.error || `${f.lga_name} LGA · missing ${missing}`}
          </p>
        </div>
        <input aria-label={`NHFR code for ${f.name}`} value={code} onChange={type('code')} placeholder="03/31/1/1/1/0000" disabled={Boolean(f.nhfr_code)} className={box} />
        <input aria-label={`Latitude for ${f.name}`} value={lat} onChange={type('lat')} placeholder="5.0303" inputMode="decimal" disabled={f.latitude !== null} className={box} />
        <input aria-label={`Longitude for ${f.name}`} value={lon} onChange={type('lon')} placeholder="7.9587" inputMode="decimal" disabled={f.latitude !== null} className={box} />
        <select aria-label={`Where the coordinates came from for ${f.name}`} value={source} onChange={type('source')} disabled={f.latitude !== null} className={box}>
          {SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <div className="flex flex-col gap-1">
          <button type="button" disabled={state.busy || state.saved} onClick={() => save(false)} className={state.saved ? ui.primary : ui.outline}>{state.saved ? 'Saved' : state.busy ? 'Saving…' : 'Save'}</button>
          {state.far && <button type="button" onClick={() => save(true)} className={ui.secondary}>Save anyway</button>}
        </div>
      </div>
      {result && (
        <div className="flex flex-wrap items-center gap-2.5 px-3.5 pb-3">
          <span className="text-xs font-bold uppercase tracking-wide text-[#2e4a44]">GRID3</span>
          {s ? (
            <>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STRENGTH[s.strength].cls}`}>{STRENGTH[s.strength].label}</span>
              <span className="min-w-[240px] flex-1 text-sm text-[#17322d]">
                {s.name} (record {s.ref}){s.nhfr_code ? `, NHFR ${s.nhfr_code}` : s.code_used_by ? `, its NHFR code is already used by ${s.code_used_by}` : ', no NHFR code'}. {s.why}
              </span>
              {usable && !state.saved && (
                <>
                  <button type="button" aria-pressed={choice === 'use'} onClick={() => onChoose('use')}
                    className={`min-h-[36px] rounded-lg border border-[#087f73] px-3 text-sm font-semibold ${choice === 'use' ? 'bg-[#087f73] text-white' : 'bg-white text-[#087f73]'}`}>Use this</button>
                  <button type="button" aria-pressed={choice === 'no'} onClick={reject}
                    className={`min-h-[36px] rounded-lg border border-[#c45a4a] px-3 text-sm font-semibold ${choice === 'no' ? 'bg-[#a1392b] text-white' : 'bg-white text-[#a1392b]'}`}>Not this one</button>
                </>
              )}
            </>
          ) : (
            <span className="text-sm text-[#4d6660]">No facility with a similar name in this LGA. Type the details from a visit, or use "Use my current location" in the facility panel when you are there.</span>
          )}
        </div>
      )}
    </div>
  );
}
