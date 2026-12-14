import { useEffect, useState } from 'react';

// System setup › CQI meetings (board 16): each state chooses whether its
// facilities hold their CQI meeting every month or every quarter. Quarterly
// unless the state changes it. The dashboard and the Meetings tab use it.
export default function MeetingsTab({ api, onDone }) {
  const [states, setStates] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let active = true;
    api('/meetings/frequency')
      .then((rows) => { if (active) setStates(rows); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api]);

  async function change(state, value) {
    setBusy(state.id);
    setError('');
    try {
      await api(`/meetings/frequency/${state.id}`, { method: 'PUT', body: { meeting_frequency: value } });
      setStates((rows) => rows.map((s) => (s.id === state.id ? { ...s, meeting_frequency: value } : s)));
      onDone(`${state.name} now holds CQI meetings ${value === 'monthly' ? 'every month' : 'every quarter'}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-4 p-5">
      <p className="max-w-3xl text-sm text-[#4d6660]">
        How often each facility&apos;s CQI team must meet. A facility that has no meeting with complete minutes in the month or
        quarter shows on the dashboard of its LGA Supervisor and State CQI Coordinator.
      </p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!states && !error && <p role="status" className="text-sm text-[#4a6660]">Loading states…</p>}
      {states && (
        <table className="w-full max-w-2xl text-sm">
          <thead>
            <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
              <th scope="col" className="px-3 py-2 font-semibold">State</th>
              <th scope="col" className="px-3 py-2 font-semibold">CQI meetings</th>
            </tr>
          </thead>
          <tbody>
            {states.map((s) => (
              <tr key={s.id} className="border-t border-[#eaf0ee]">
                <td className="px-3 py-2.5 font-semibold text-[#17322d]">{s.name}</td>
                <td className="px-3 py-2.5">
                  {s.can_change ? (
                    <div role="radiogroup" aria-label={`CQI meetings in ${s.name}`} className="flex gap-2">
                      {[['monthly', 'Every month'], ['quarterly', 'Every quarter']].map(([value, text]) => (
                        <label key={value} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 ${s.meeting_frequency === value ? 'border-[#087f73] bg-[#e6f4f0] font-semibold text-[#064b3e]' : 'border-[#cddcd7] text-[#2e4a44]'}`}>
                          <input type="radio" name={`freq-${s.id}`} checked={s.meeting_frequency === value} disabled={busy === s.id}
                            onChange={() => change(s, value)} className="accent-[#087f73]" />
                          {text}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[#2e4a44]">{s.meeting_frequency === 'monthly' ? 'Every month' : 'Every quarter'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
