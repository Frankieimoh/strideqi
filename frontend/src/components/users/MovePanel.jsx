import { useEffect, useState } from 'react';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const primary = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondary = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const danger = 'rounded-lg border border-[#f3c3ba] bg-white px-4 py-2 text-sm font-semibold text-[#8f2b1c] hover:bg-[#fdf3f1] disabled:opacity-60';
const formatDate = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const STEP_STYLE = {
  done: 'border-[#9fd0c5] bg-[#e6f4f0] text-[#064b3e]',
  now: 'border-[#087f73] bg-[#087f73] text-white',
  later: 'border-[#cddcd7] bg-white text-[#4a6660]'
};

function steps(m) {
  const requested = { label: `Requested ${formatDate(m.created_at)}`, state: 'done' };
  if (!m.cross_state) return [requested, { label: 'Approved by the State CQI Coordinator', state: m.status === 'pending' ? 'now' : 'done' }];
  return [
    requested,
    { label: `Released by ${m.from.state_name}`, state: m.status === 'pending' ? 'now' : 'done' },
    { label: `Accepted by ${m.to.state_name}`, state: m.status === 'released' ? 'now' : m.status === 'pending' ? 'later' : 'done' }
  ];
}

function handoverText(item) {
  if (item.key === 'activities') return `${item.count} open ${item.count === 1 ? 'activity is' : 'activities are'} assigned to them here`;
  if (item.key === 'plans') return `${item.count} open CQI ${item.count === 1 ? 'plan' : 'plans'} at this facility${item.other_focal ? '; another Focal Person stays' : ''}`;
  if (item.key === 'validations') return `${item.count} team ${item.count === 1 ? 'report is' : 'reports are'} waiting for Focal Person validation`;
  if (item.key === 'no_focal') return 'The facility will have no Focal Person. It shows as a gap until someone is assigned.';
  if (item.key === 'reviews') return `${item.count} ${item.count === 1 ? 'plan is' : 'plans are'} waiting for LGA review`;
  return '';
}

export default function MovePanel({ api, moveId, onClose, onDone }) {
  const [m, setM] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [activities, setActivities] = useState('');
  const [mode, setMode] = useState(null); // 'return' | 'reject'
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api(`/redeployments/${moveId}`)
      .then((data) => {
        if (!active) return;
        setM(data.request);
        setRoleCode(data.request.to.role_code);
      })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [api, moveId]);

  async function act(action, body) {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/redeployments/${moveId}/${action}`, { method: 'POST', body: JSON.stringify(body) });
      onDone(result?.message || 'Done.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (loadError) return <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</section>;
  if (!m) return <section className="rounded-xl border border-[#cddcd7] bg-white p-5 text-sm text-[#4a6660]">Loading…</section>;

  const items = m.handover?.items || [];
  const needsActivities = items.some((i) => i.key === 'activities');
  const handoverBody = m.handover ? { handover: { activities: activities || undefined } } : {};
  const title = { release: `Release to ${m.to.state_name}`, approve: `Approve move within ${m.from.state_name}`, accept: `Accept from ${m.from.state_name}` }[m.step] || 'Move request';

  return (
    <section aria-labelledby="move-panel-title" className="space-y-4 rounded-xl border-2 border-[#087f73] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="move-panel-title" className="text-lg font-semibold text-[#17322d]">{title}: {m.user.name}</h2>
          <p className="text-sm text-[#4d6660]">Requested by {m.requested_by} · takes effect {formatDate(m.effective_date)}</p>
        </div>
        <button type="button" onClick={onClose} className={secondary}>Close</button>
      </div>

      <ol aria-label="Approval steps" className="flex flex-wrap gap-2">
        {steps(m).map((s, i) => (
          <li key={s.label} aria-current={s.state === 'now' ? 'step' : undefined} className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${STEP_STYLE[s.state]}`}>{i + 1}. {s.label}</li>
        ))}
      </ol>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-[#f7faf9] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">From</p>
          <p className="mt-1 font-semibold text-[#17322d]">{m.from.role_label}</p>
          <p className="text-sm text-[#2e4a44]">{m.from.place}</p>
        </div>
        <div className="rounded-lg bg-[#f0f8f6] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">To</p>
          {m.can_act && ['approve', 'accept'].includes(m.step) && m.role_options.length > 0 ? (
            <label className="mt-1 block text-xs text-[#4d6660]">
              Role (you decide; they asked for {m.to.role_label})
              <select value={roleCode} onChange={(e) => setRoleCode(e.target.value)} className={field}>
                {m.role_options.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
              </select>
            </label>
          ) : <p className="mt-1 font-semibold text-[#17322d]">{m.to.role_label}</p>}
          <p className="mt-1 text-sm text-[#2e4a44]">{m.to.place}</p>
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Reason given</p>
        <p className="mt-1 text-sm text-[#17322d]">{m.reason}</p>
        {m.released_by && <p className="mt-1 text-sm text-[#1d4f91]">Released by {m.released_by} on {formatDate(m.released_at)}, with handover decided.</p>}
        {m.decision_note && <p className="mt-1 text-sm text-[#8a4b08]">Note: {m.decision_note}</p>}
      </div>

      {m.can_act && m.handover && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[#17322d]">Handover: what {m.user.name.split(' ')[0]} leaves behind</h3>
          {items.length === 0 && <p className="text-sm text-[#4a6660]">Nothing open is assigned to them here.</p>}
          {items.map((item) => (
            <div key={item.key} className="rounded-lg border border-[#f1d6a4] bg-[#fffaf1] p-3 text-sm">
              <p className="text-[#5c3a0b]">{handoverText(item)}</p>
              {item.key === 'activities' && (
                <>
                  <ul className="mt-1 list-disc pl-5 text-xs text-[#8a6a3c]">{item.titles.map((t) => <li key={t}>{t}</li>)}</ul>
                  <label className="mt-2 block text-xs font-semibold text-[#2e4a44]">
                    Who takes over these activities?
                    <select value={activities} onChange={(e) => setActivities(e.target.value)} className={field}>
                      <option value="">Choose…</option>
                      {m.handover.candidates.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.role_label})</option>)}
                      <option value="unassign">Nobody yet: the plans show "No owner yet"</option>
                    </select>
                  </label>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="rounded-lg bg-[#f7faf9] p-3 text-sm text-[#2e4a44]">
        On {formatDate(m.effective_date)} the old role closes with an end date (the history is kept) and the new one starts.
        Plans, reports and decisions made so far stay credited to {m.user.name.split(' ')[0]}.
      </p>

      {mode && (
        <label className="block text-sm font-semibold text-[#2e4a44]">
          {mode === 'return' ? 'What needs clarifying (the staff member sees this)' : 'Reason for rejecting'}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {m.can_act ? (
        <div className="flex flex-wrap items-center gap-2">
          {!mode && (
            <>
              <button type="button" disabled={busy || (needsActivities && !activities)} className={primary}
                onClick={() => act(m.step === 'release' ? 'release' : 'approve', m.step === 'release' ? handoverBody : { roleCode, ...handoverBody })}>
                {{ release: `Release to ${m.to.state_name}`, approve: 'Approve move', accept: `Accept into ${m.to.state_name}` }[m.step]}
              </button>
              <button type="button" onClick={() => { setMode('return'); setNote(''); }} className={secondary}>Return for clarification</button>
              <button type="button" onClick={() => { setMode('reject'); setNote(''); }} className={danger}>Reject</button>
            </>
          )}
          {mode && (
            <>
              <button type="button" disabled={busy || note.trim().length < 5} className={mode === 'reject' ? danger : primary} onClick={() => act(mode, { note: note.trim() })}>
                {mode === 'return' ? 'Send back' : 'Reject move'}
              </button>
              <button type="button" onClick={() => setMode(null)} className={secondary}>Cancel</button>
            </>
          )}
          <span className="text-xs text-[#4a6660]">
            {m.step === 'release' ? `The ${m.to.state_name} coordinator is told and decides the role there.` : 'The staff member is told.'}
          </span>
        </div>
      ) : (
        <p className="text-sm text-[#4a6660]">{m.stage}</p>
      )}
    </section>
  );
}
