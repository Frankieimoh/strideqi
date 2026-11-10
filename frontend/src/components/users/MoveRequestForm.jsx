import { useState } from 'react';
import GeoPicker from './GeoPicker.jsx';
import { ROLE_LABELS, MOVABLE_ROLES } from '../../lib/roles.js';

// "Request a move": used by staff for themselves and by a coordinator on
// someone's behalf (userId given).
const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';

const depthFor = (roleCode, mePlace) => {
  if (roleCode === 'facility_focal' || roleCode === 'facility_team_member') return 'facility';
  if (roleCode === 'lga_supervisor') return 'lga';
  return mePlace; // M&E Officer: state or LGA
};

export default function MoveRequestForm({ api, userId, currentRole, onCancel, onSent }) {
  const today = new Date().toISOString().slice(0, 10);
  const [roleCode, setRoleCode] = useState(MOVABLE_ROLES.includes(currentRole) ? currentRole : 'facility_focal');
  const [meLevel, setMeLevel] = useState('state');
  const [place, setPlace] = useState({ stateId: '', lgaId: '', facilityId: '' });
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const depth = depthFor(roleCode, meLevel);
  const ready = place.stateId && (depth === 'state' || place.lgaId) && (depth !== 'facility' || place.facilityId) && date >= today && reason.trim().length >= 10;

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/redeployments', {
        method: 'POST',
        body: JSON.stringify({
          ...(userId ? { userId } : {}),
          toRoleCode: roleCode,
          toStateId: place.stateId,
          toLgaId: depth === 'state' ? null : place.lgaId || null,
          toFacilityId: depth === 'facility' ? place.facilityId || null : null,
          effectiveDate: date,
          reason: reason.trim()
        })
      });
      onSent(result?.message || 'Move request sent.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} aria-labelledby="move-form-title" className="space-y-4 rounded-xl border-2 border-[#087f73] bg-white p-4">
      <div>
        <h3 id="move-form-title" className="font-semibold text-[#17322d]">{userId ? 'Start a move for this person' : 'Request a move'}</h3>
        <p className="text-sm text-[#4d6660]">
          For a posting to another facility, LGA or state. The State CQI Coordinator decides; a move to another state is
          released by the current coordinator and accepted by the new one.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Role at the new posting
          <select value={roleCode} onChange={(e) => { setRoleCode(e.target.value); setPlace((p) => ({ ...p, facilityId: '' })); }} className={field}>
            {MOVABLE_ROLES.map((code) => (
              <option key={code} value={code}>{code === currentRole ? `Same role (${ROLE_LABELS[code]})` : ROLE_LABELS[code]}</option>
            ))}
          </select>
        </label>
        {roleCode === 'me_officer' && (
          <label className={label}>
            Level
            <select value={meLevel} onChange={(e) => setMeLevel(e.target.value)} className={field}>
              <option value="state">State</option>
              <option value="lga">LGA</option>
            </select>
          </label>
        )}
        <label className={label}>
          Date the move takes effect
          <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>
      </div>
      <GeoPicker api={api} depth={depth} value={place} onChange={setPlace} idPrefix="move" labels={{ state: 'New state', lga: 'New LGA', facility: 'New facility' }} />
      <label className={label}>
        Reason for the move
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={field}
          placeholder="For example: posted by the State Ministry of Health to Ikot Ebok PHC from 1 December." />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || !ready} className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]">
          {busy ? 'Sending…' : 'Send request'}
        </button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44]">Cancel</button>
        <span className="text-xs text-[#4a6660]">You keep your current access until the move is approved and its date arrives.</span>
      </div>
    </form>
  );
}
