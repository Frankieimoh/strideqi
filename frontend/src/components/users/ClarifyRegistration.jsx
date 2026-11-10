import { useState } from 'react';
import GeoPicker from './GeoPicker.jsx';
import { useApi } from '../../lib/api.js';

// Shown on the sign-in page when a registration was returned for
// clarification: the reviewer's note and a way to correct the place,
// including switching to (or from) national level.
// Not a <form> because it sits inside the sign-in form.
export default function ClarifyRegistration({ email, password, note, request, onDone }) {
  const api = useApi(null);
  const [place, setPlace] = useState({ stateId: request.stateId || '', lgaId: request.lgaId || '', facilityId: request.facilityId || '' });
  const [national, setNational] = useState(Boolean(request.nationalLevel));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    setBusy(true);
    setError('');
    try {
      const result = await api('/auth/registration/clarify', {
        method: 'POST',
        body: JSON.stringify(national
          ? { email, password, nationalLevel: true }
          : { email, password, stateId: place.stateId, lgaId: place.lgaId || null, facilityId: place.facilityId || null })
      });
      onDone(result.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div role="alert" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">Your registration was returned for clarification.</p>
      <p>Note from the reviewer: “{note}”</p>
      <p className="text-xs">
        You asked for: {request.nationalLevel
          ? 'national level'
          : [request.facilityName, request.lgaName && `${request.lgaName} LGA`, request.stateName].filter(Boolean).join(', ') || 'no facility'}.
        Correct it below and send it back.
      </p>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={national} onChange={(e) => setNational(e.target.checked)} className="h-4 w-4 accent-[#087f73]" />
        I work at national level
      </label>
      {!national && (
        <div className="rounded-lg bg-white p-3">
          <GeoPicker api={api} depth="facility" value={place} onChange={setPlace} idPrefix="clarify" />
        </div>
      )}
      {error && <p className="text-red-700">{error}</p>}
      <button type="button" disabled={busy || (!national && !place.stateId)} onClick={send}
        className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {busy ? 'Sending…' : 'Send corrected details'}
      </button>
    </div>
  );
}
