import { useEffect, useState } from 'react';

// State -> LGA -> facility picker using the public geography lists.
// depth: 'state' | 'lga' | 'facility' decides how many selects appear.
// value: { stateId, lgaId, facilityId }; onChange receives the next value.
// lockState keeps the chosen state fixed (a State CQI Coordinator's own state).
const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15 disabled:bg-[#f3f7f6]';
const label = 'block text-sm font-semibold text-[#2e4a44]';

function useList(api, path) {
  const [state, setState] = useState({ path: null, items: [] });
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    api(path).then((items) => { if (active) setState({ path, items: items || [] }); }).catch(() => { if (active) setState({ path, items: [] }); });
    return () => { active = false; };
  }, [api, path]);
  return state.path === path ? state.items : [];
}

export default function GeoPicker({ api, depth, value, onChange, allowedStates, idPrefix = 'geo', labels = {}, lockState = false }) {
  const allStates = useList(api, '/auth/registration/states');
  const states = allowedStates ? allStates.filter((s) => allowedStates.includes(s.id)) : allStates;
  const lgas = useList(api, depth !== 'state' && value.stateId ? `/auth/registration/lgas?state_id=${value.stateId}` : null);
  const facilities = useList(api, depth === 'facility' && value.lgaId ? `/auth/registration/facilities?lga_id=${value.lgaId}` : null);

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={label}>
        {labels.state || 'State'}
        <select id={`${idPrefix}-state`} value={value.stateId || ''} disabled={lockState} onChange={(e) => onChange({ stateId: e.target.value, lgaId: '', facilityId: '' })} className={field}>
          <option value="">Select state</option>
          {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {depth !== 'state' && (
        <label className={label}>
          {labels.lga || 'LGA'}
          <select id={`${idPrefix}-lga`} value={value.lgaId || ''} disabled={!value.stateId} onChange={(e) => onChange({ ...value, lgaId: e.target.value, facilityId: '' })} className={field}>
            <option value="">{depth === 'lga' ? 'Select LGA' : 'Select LGA'}</option>
            {lgas.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}
      {depth === 'facility' && (
        <label className={label}>
          {labels.facility || 'Facility'}
          <select id={`${idPrefix}-facility`} value={value.facilityId || ''} disabled={!value.lgaId} onChange={(e) => onChange({ ...value, facilityId: e.target.value })} className={field}>
            <option value="">Select facility</option>
            {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
