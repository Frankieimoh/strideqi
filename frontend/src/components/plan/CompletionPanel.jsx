import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Flag, Lock } from 'lucide-react';

// Completing a plan, on the Overview tab of an approved plan (agreed
// 10 November 2026). Shows what is still needed, lets the Focal Person
// complete the plan with a closing note, and lets the State CQI Coordinator
// reopen a completed plan with a reason.

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const when = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

const TAB_FOR = { endlines_recorded: 'results', activities_closed: 'actions', no_waiting_progress: 'progress' };

export default function CompletionPanel({ api, plan, planBase, onChanged }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    api(`/cqi/plans/${plan.id}/completion`)
      .then((data) => { if (active) { setState(data); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, plan.id, plan.implementation_status, reload]);

  async function act(path, body) {
    setBusy(true);
    setError('');
    try {
      const r = await api(`/cqi/plans/${plan.id}/${path}`, { method: 'POST', body });
      setMessage(r.message);
      setOpen(false);
      setNote('');
      setReason('');
      setReload((k) => k + 1);
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!state) return error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null;

  if (state.completed) {
    return (
      <section aria-labelledby="completion-title" className="space-y-3 rounded-xl border border-[#0f3d36]/30 bg-[#f6f8f8] p-5">
        <h3 id="completion-title" className="flex items-center gap-2 font-semibold text-[#0f3d36]">
          <Lock aria-hidden="true" className="h-4 w-4" /> Plan completed
        </h3>
        <p className="text-sm text-[#2e4a44]">
          Completed {when(state.completed_at)}{state.completed_by_name ? ` by ${state.completed_by_name}` : ''}. The plan is locked:
          results, progress and PDSA cycles can no longer be changed.
        </p>
        {state.closing_note && (
          <div className="rounded-lg bg-white p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#087f73]">Closing note</p>
            <p className="mt-1 whitespace-pre-wrap text-[#17322d]">{state.closing_note}</p>
          </div>
        )}
        {message && <p role="status" className="text-sm text-[#064b3e]">{message}</p>}
        {state.can_reopen && (
          open ? (
            <div className="space-y-2 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] p-3">
              <label htmlFor="reopen-reason" className="block text-sm font-semibold text-[#6b3a06]">Why does this plan need reopening?</label>
              <textarea id="reopen-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} className={field} />
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => act('reopen', { reason })} className={primaryButton}>{busy ? 'Reopening…' : 'Reopen the plan'}</button>
                <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(''); }} className={secondaryButton}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setOpen(true)} className={secondaryButton}>Reopen this plan</button>
          )
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="completion-title" className="space-y-3 rounded-xl border border-[#cddcd7] bg-white p-5">
      <div>
        <h3 id="completion-title" className="flex items-center gap-2 font-semibold text-[#17322d]">
          <Flag aria-hidden="true" className="h-4 w-4 text-[#087f73]" /> Completing the plan
        </h3>
        <p className="mt-1 text-sm text-[#4a6660]">
          When the work is done, the Focal Person completes the plan. It needs an endline recorded for every objective, every activity
          completed or cancelled, and a short closing note. M&E can verify the endlines before or after completion. A completed plan is
          locked.
        </p>
      </div>
      {state.reopened && (
        <div className="space-y-2 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] p-3 text-sm">
          <p className="font-semibold text-[#6b3a06]">
            Reopened {when(state.reopened.at)}{state.reopened.by_name ? ` by ${state.reopened.by_name}` : ''}
          </p>
          <p className="text-[#6b3a06]">Reason: {state.reopened.reason}</p>
          {state.closing_note && (
            <div className="rounded-md bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">
                Closing note from the earlier completion{state.reopened.previous_completed_at ? ` on ${when(state.reopened.previous_completed_at)}` : ''}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[#2e4a44]">{state.closing_note}</p>
            </div>
          )}
          <p className="text-xs text-[#6b3a06]">Completing the plan again replaces this note.</p>
        </div>
      )}
      <ul className="space-y-2">
        {state.checks.map((c) => (
          <li key={c.key} className="text-sm">
            <p className={`flex items-center gap-2 font-semibold ${c.ok ? 'text-[#064b3e]' : 'text-[#17322d]'}`}>
              {c.ok ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-[#087f73]" /> : <Circle aria-hidden="true" className="h-4 w-4 text-[#b07a2a]" />}
              {c.label}
              <span className="sr-only">{c.ok ? '(done)' : '(not yet)'}</span>
            </p>
            {!c.ok && (
              <ul className="ml-6 mt-0.5 list-disc space-y-0.5 pl-4 text-[#6b3a06]">
                {c.issues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            )}
            {!c.ok && TAB_FOR[c.key] && (
              <Link to={`${planBase}/${TAB_FOR[c.key]}`} className="ml-6 text-xs font-semibold text-[#087f73] underline">Go to the {TAB_FOR[c.key]} tab</Link>
            )}
          </li>
        ))}
      </ul>
      {message && <p role="status" className="text-sm text-[#064b3e]">{message}</p>}
      {state.can_complete && (
        open ? (
          <div className="space-y-2 rounded-lg border border-[#b4c9c3] p-3">
            <label htmlFor="closing-note" className="block text-sm font-semibold text-[#2e4a44]">Closing note</label>
            <p className="text-xs text-[#4a6660]">What worked, what did not, and what the facility will keep doing. At least 20 characters.</p>
            <textarea id="closing-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={3000} className={field} />
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !state.ready} onClick={() => act('complete', { closing_note: note })} className={primaryButton}>
                {busy ? 'Completing…' : 'Complete the plan'}
              </button>
              <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(''); }} className={secondaryButton}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={!state.ready} onClick={() => setOpen(true)} className={primaryButton}>
            Complete this plan
          </button>
        )
      )}
      {state.can_complete && !state.ready && <p className="text-xs text-[#4a6660]">The button opens once every item above is done.</p>}
    </section>
  );
}
