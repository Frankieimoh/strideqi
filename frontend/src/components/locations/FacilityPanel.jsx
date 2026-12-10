import { useEffect, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { FACILITY_TYPES, LOCATION, SOURCES, formatDate, ui } from './shared.js';

const blank = { name: '', facilityType: '', nhfrCode: '', lgaId: '', latitude: '', longitude: '', coordinateSource: 'Other' };
const str = (v) => (v === null || v === undefined ? '' : String(v));

// Add, edit or view one facility. facilityId null = add a new one.
// initialLgaId: the LGA a new facility starts in (from the Org units tab).
export default function FacilityPanel({ api, facilityId, lgas, editStates, onClose, onDone, initialLgaId = '' }) {
  const [f, setF] = useState(null);
  const [form, setForm] = useState({ ...blank, lgaId: facilityId ? '' : initialLgaId });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [far, setFar] = useState(false);
  const [gpsNote, setGpsNote] = useState('');
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    let active = true;
    if (!facilityId) return undefined;
    api(`/locations/facilities/${facilityId}`).then((d) => {
      if (!active) return;
      setF(d);
      setForm({
        name: d.name, facilityType: d.facility_type || '', nhfrCode: d.nhfr_code || '', lgaId: d.lga_id,
        latitude: str(d.latitude), longitude: str(d.longitude), coordinateSource: d.coordinate_source || 'Other'
      });
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, facilityId]);

  const adding = !facilityId;
  const editable = adding || (f && f.can_edit && f.is_active);
  const lgaChoices = lgas.filter((l) => editStates.includes(l.state_id) && (adding || !f || l.state_id === f.state_id));
  const set = (k) => (e) => { setForm((x) => ({ ...x, [k]: e.target.value })); setFar(false); };

  function useMyLocation() {
    setGpsNote('');
    if (!navigator.geolocation) { setGpsNote('This browser cannot read your location. Type the numbers instead.'); return; }
    setGpsNote('Reading your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((x) => ({ ...x, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6), coordinateSource: 'Field verified' }));
        setGpsNote(`Captured now, accurate to about ${Math.round(pos.coords.accuracy)} m. Saved as field verified, which imports and GRID3 never overwrite.`);
        setFar(false);
      },
      (err) => setGpsNote(err.code === 1 ? 'Location permission was refused. Allow it in the browser, or type the numbers.' : 'Could not read your location. Try again outside, or type the numbers.'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }

  async function save(confirmFar = false) {
    setBusy(true);
    setError('');
    const body = { reason: reason.trim() };
    if (adding || form.name !== f.name) body.name = form.name;
    if (adding || form.facilityType !== (f.facility_type || '')) body.facilityType = form.facilityType || null;
    if (adding || form.nhfrCode !== (f.nhfr_code || '')) body.nhfrCode = form.nhfrCode.trim() || null;
    if (adding || form.lgaId !== f.lga_id) body.lgaId = form.lgaId;
    const locChanged = adding
      ? form.latitude !== '' || form.longitude !== ''
      : form.latitude !== str(f.latitude) || form.longitude !== str(f.longitude) || (form.latitude !== '' && form.coordinateSource !== (f.coordinate_source || 'Other'));
    if (locChanged) {
      body.latitude = form.latitude === '' ? null : form.latitude;
      body.longitude = form.longitude === '' ? null : form.longitude;
      body.coordinateSource = form.latitude === '' ? null : form.coordinateSource;
    }
    if (confirmFar) body.confirmFar = true;
    try {
      const saved = adding
        ? await api('/locations/facilities', { method: 'POST', body: JSON.stringify(body) })
        : await api(`/locations/facilities/${f.id}`, { method: 'PUT', body: JSON.stringify(body) });
      onDone(adding ? `${saved.name} added to ${saved.lga_name} LGA.` : `Changes to ${saved.name} saved and recorded in the audit log.`);
    } catch (e) {
      setFar(e.data?.code === 'far_from_state');
      setError(e.message);
      setBusy(false);
    }
  }

  async function closeOrReopen(kind) {
    setBusy(true);
    setError('');
    try {
      const r = await api(`/locations/facilities/${f.id}/${kind}`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      onDone(r.message);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  if (!adding && !f) {
    return <section className={ui.panel}>{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm text-[#4d6660]">Loading…</p>}</section>;
  }

  // The badge follows what is in the boxes, so a captured location shows before saving.
  const formLoc = !form.latitude ? 'missing' : form.coordinateSource === 'Field verified' ? 'verified' : form.coordinateSource === 'GRID3 provisional' ? 'grid3' : 'other';
  const edited = adding || form.latitude !== str(f.latitude) || form.longitude !== str(f.longitude) || (form.latitude !== '' && form.coordinateSource !== (f.coordinate_source || 'Other'));
  const loc = edited ? formLoc : f.location;
  const facts = f ? [
    ['Facility CQI Focal Person', f.focal || 'None. Assign one in Users', !f.focal],
    ['Team members', String(f.team), false],
    ['Open CQI plans', String(f.open_plans), false]
  ] : [];

  return (
    <section aria-labelledby="facility-panel-title" className={ui.panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="facility-panel-title" className="text-lg font-bold text-[#17322d]">{adding ? 'Add a facility' : f.name}</h2>
          {!adding && (
            <p className="mt-1 text-sm text-[#4d6660]">
              {f.lga_name} LGA · {f.state_name}{f.is_active ? '' : ` · Closed on ${formatDate(f.closed_at)}: ${f.closed_reason}`}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose} className={ui.secondary}>Close</button>
      </div>

      {!editable ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['NHFR code', f.nhfr_code || 'Not recorded'],
            ['Facility type', f.facility_type || 'Not recorded'],
            ['Location', `${LOCATION[f.location].label}${f.latitude !== null ? ` (${f.latitude}, ${f.longitude})` : ''}`],
            ...facts.map(([a, b]) => [a, b])
          ].map(([a, b]) => (
            <div key={a} className="rounded-lg border border-[#cddcd7] p-3">
              <p className="text-xs text-[#4d6660]">{a}</p>
              <p className="mt-0.5 font-semibold text-[#17322d]">{b}</p>
            </div>
          ))}
          {f.can_edit && !f.is_active && (
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <label className={ui.label}>Reason for reopening
                <input value={reason} onChange={(e) => setReason(e.target.value)} className={ui.field} placeholder="e.g. Services resumed in January" />
              </label>
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => closeOrReopen('reopen')} className={ui.primary}>Reopen facility</button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className={ui.label}>Facility name
              <input value={form.name} onChange={set('name')} className={ui.field} />
            </label>
            <label className={ui.label}>Facility type
              <select value={form.facilityType} onChange={set('facilityType')} className={ui.field}>
                <option value="">Not recorded</option>
                {[...new Set([...FACILITY_TYPES, form.facilityType].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className={ui.label}>NHFR code
              <input value={form.nhfrCode} onChange={set('nhfrCode')} placeholder="e.g. 03/31/1/2/1/0004" className={ui.field} />
            </label>
            <label className={ui.label}>LGA
              <select value={form.lgaId} onChange={set('lgaId')} className={ui.field}>
                <option value="">Choose the LGA</option>
                {lgaChoices.map((l) => <option key={l.id} value={l.id}>{l.name} LGA</option>)}
              </select>
            </label>
          </div>

          <div className="space-y-3 rounded-lg border border-[#cddcd7] bg-[#f7faf9] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#17322d]">Location on the map</h3>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${LOCATION[loc].cls}`}>{LOCATION[loc].label}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={ui.label}>Latitude
                <input value={form.latitude} onChange={set('latitude')} inputMode="decimal" placeholder="5.0303" className={ui.field} />
              </label>
              <label className={ui.label}>Longitude
                <input value={form.longitude} onChange={set('longitude')} inputMode="decimal" placeholder="7.9587" className={ui.field} />
              </label>
              <label className={ui.label}>Coordinates from
                <select value={form.coordinateSource} onChange={set('coordinateSource')} className={ui.field}>
                  {SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={useMyLocation} className={ui.outline}><LocateFixed aria-hidden="true" className="h-4 w-4" />Use my current location</button>
              <p className="flex-1 text-sm text-[#4d6660]">
                {gpsNote || (f?.location_updated_by_name
                  ? `Last set by ${f.location_updated_by_name} on ${formatDate(f.location_updated_at)}.`
                  : 'Standing at the facility? Use your current location; it is saved as field verified.')}
              </p>
            </div>
          </div>

          {facts.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              {facts.map(([a, b, warn]) => (
                <div key={a} className="rounded-lg border border-[#cddcd7] p-3">
                  <p className="text-xs text-[#4d6660]">{a}</p>
                  <p className={`mt-0.5 font-semibold ${warn ? 'text-[#8a4b08]' : 'text-[#17322d]'}`}>{b}</p>
                </div>
              ))}
            </div>
          )}

          <label className={ui.label}>{closing ? 'Reason for closing' : 'Reason for the change (kept in the audit log)'}
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={ui.field}
              placeholder={closing ? 'e.g. Facility shut down by the State Ministry of Health' : 'e.g. NHFR code confirmed with the facility in-charge'} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {closing ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => closeOrReopen('close')} className={ui.danger}>Mark as closed</button>
                <button type="button" onClick={() => { setClosing(false); setError(''); }} className={ui.secondary}>Cancel</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || reason.trim().length < 5 || !form.name.trim() || !form.lgaId} onClick={() => save(false)} className={ui.primary}>
                  {busy ? 'Saving…' : adding ? 'Add facility' : 'Save changes'}
                </button>
                {far && <button type="button" disabled={busy} onClick={() => save(true)} className={ui.outline}>Save anyway</button>}
                <button type="button" onClick={onClose} className={ui.secondary}>Cancel</button>
              </div>
            )}
            {!adding && !closing && (
              <button type="button" onClick={() => { setClosing(true); setError(''); }} className={ui.danger}>Mark facility as closed</button>
            )}
          </div>
          {closing && (
            <p className="text-sm text-[#4d6660]">A closed facility keeps its plans, people and history. It is hidden from registration, new plans and moves. A facility with staff or open plans cannot be closed until they are moved or completed.</p>
          )}
        </div>
      )}
    </section>
  );
}
