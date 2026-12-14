import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, History, RotateCcw } from 'lucide-react';
import PdsaSummary from './PdsaSummary.jsx';
import PopUp, { CloseButton } from '../layout/PopUp.jsx';

const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_TEXT = {
  pending: 'not started',
  in_progress: 'in progress',
  completed: 'completed',
  blocked: 'blocked',
  cancelled: 'cancelled'
};

const UPDATE_STATUS = {
  validated: { label: 'Validated', className: 'bg-[#d9efe9] text-[#064b3e]' },
  self_reported: { label: 'Self-reported', className: 'bg-[#e6f4f0] text-[#2e6b60]' },
  pending: { label: 'Waiting for validation', className: 'bg-[#fff1d9] text-[#8a4b08]' },
  returned: { label: 'Returned', className: 'bg-[#fde8e4] text-[#8f2b1c]' }
};

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const formatDate = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

function daysAgo(value, now) {
  const days = Math.floor((now - new Date(value).getTime()) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function overdueDays(item, now) {
  if (!item.due_date || ['completed', 'cancelled'].includes(item.status)) return 0;
  const due = new Date(`${item.due_date}T23:59:59`).getTime();
  return now > due ? Math.ceil((now - due) / DAY_MS) : 0;
}

const accepted = (item) => (item.validated_progress_percent == null ? 0 : Number(item.validated_progress_percent));

/** Plan figures, matching the plans list: every activity counts, no accepted update = 0%. */
function summarise(actions, now) {
  const n = actions.length || 1;
  const validated = actions.reduce((sum, a) => sum + (a.accepted_validation_status === 'validated' ? accepted(a) : 0), 0) / n;
  const selfReported = actions.reduce((sum, a) => sum + (a.accepted_validation_status === 'self_reported' ? accepted(a) : 0), 0) / n;
  const byStatus = actions.reduce((counts, a) => ({ ...counts, [a.status]: (counts[a.status] || 0) + 1 }), {});
  return {
    total: Math.round(validated + selfReported),
    validated: Math.round(validated),
    selfReported: Math.round(selfReported),
    waiting: actions.filter((a) => a.pending_update_id).length,
    overdue: actions.filter((a) => overdueDays(a, now) > 0).length,
    byStatus
  };
}

function Card({ label, value, note, tone }) {
  return (
    <div className={`rounded-xl border p-4 ${tone === 'warn' ? 'border-[#f1d6a4] bg-[#fff8ec]' : tone === 'alert' ? 'border-[#f3c3ba] bg-[#fdf3f1]' : 'border-[#cddcd7] bg-white'}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#17322d]">{value}</p>
      {note && <p className="mt-1 text-xs text-[#4a6660]">{note}</p>}
    </div>
  );
}

function ProgressBar({ item }) {
  const value = accepted(item);
  const pending = item.pending_update_id ? Number(item.pending_progress_percent) : null;
  const solid = item.accepted_validation_status === 'validated' ? 'bg-[#087f73]' : 'bg-[#6dbfb1]';
  return (
    <div className="relative h-2.5 overflow-hidden rounded-full bg-[#e1ece8]" aria-hidden="true">
      {pending != null && pending > value && (
        <div
          className="absolute inset-y-0 left-0 rounded-full border border-[#d9a441]"
          style={{
            width: `${pending}%`,
            backgroundImage: 'repeating-linear-gradient(45deg, #fbe3b3 0 4px, #fff4e0 4px 8px)'
          }}
        />
      )}
      <div className={`absolute inset-y-0 left-0 rounded-full ${solid}`} style={{ width: `${value}%` }} />
    </div>
  );
}

function progressText(item, isFocal) {
  const parts = [];
  if (item.accepted_validation_status) {
    parts.push(`${accepted(item)}% ${item.accepted_validation_status === 'validated' ? 'validated' : 'self-reported'}`);
  }
  if (item.pending_update_id) {
    parts.push(`${item.pending_progress_percent}% waiting for ${isFocal ? 'you' : 'validation'}`);
  }
  return parts.length ? parts.join(' · ') : 'No progress reported yet';
}

function ReviewItem({ api, item, now, onDone }) {
  const [returning, setReturning] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function review(decision) {
    if (decision === 'returned' && !feedback.trim()) {
      setError('Say what needs to change so the team member can correct it.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}/updates/${item.pending_update_id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ validation_status: decision, review_notes: decision === 'returned' ? feedback.trim() : null })
      });
      onDone(decision === 'validated' ? `Validated: ${item.title}.` : `Returned to ${item.pending_reported_by_name || 'the team member'} with feedback.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <li className="rounded-lg border border-[#f1d6a4] bg-white p-4">
      <p className="text-xs text-[#4a6660]">
        <span className="font-mono">{item.reference_no}</span> · reported by {item.pending_reported_by_name || 'a team member'}, {daysAgo(item.pending_at, now)}
      </p>
      <p className="mt-1 font-semibold text-[#17322d]">
        {item.title}: {accepted(item)}% → {item.pending_progress_percent}%
      </p>
      {item.pending_notes && <p className="mt-1 text-sm italic text-[#4d6660]">“{item.pending_notes}”</p>}
      {returning && (
        <label className="mt-3 block text-sm font-semibold text-[#2e4a44]">
          Feedback for the team member
          <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} className={field} />
        </label>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {returning ? (
          <>
            <button type="button" disabled={busy} onClick={() => review('returned')} className={primaryButton}>Send back</button>
            <button type="button" disabled={busy} onClick={() => { setReturning(false); setError(''); }} className={secondaryButton}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => review('validated')} className={`${primaryButton} inline-flex items-center gap-1.5`}>
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> Validate
            </button>
            <button type="button" disabled={busy} onClick={() => setReturning(true)} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" /> Return with feedback
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Mirrors the server rule: more than 0%, and not below what is already accepted. */
function percentProblem(value, floor) {
  if (!Number.isInteger(value) || value < 1 || value > 100) return 'Progress must be a whole number from 1 to 100.';
  if (floor != null && value < floor) return `This activity is already at ${floor}%. Report ${floor}% or more.`;
  return null;
}

// A new report, or (with report) a change to the person's own waiting report.
function UpdateForm({ api, item, isFocal, report, onSaved, onCancel }) {
  const CHIPS = [25, 50, 75, 100];
  const floor = item.validated_progress_percent == null ? null : Number(item.validated_progress_percent);
  const start = report ? report.progress_percent : floor;
  const [percent, setPercent] = useState(start == null ? '' : String(start));
  const [notes, setNotes] = useState(report?.notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    const value = Number(percent);
    const problem = percentProblem(value, floor);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(report ? `/cqi/actions/${item.id}/updates/${report.id}` : `/cqi/actions/${item.id}/updates`, {
        method: report ? 'PUT' : 'POST',
        body: JSON.stringify({ progress_percent: value, notes: notes.trim() || null })
      });
      onSaved(report
        ? 'Report changed. It is still waiting for the Focal Person.'
        : isFocal ? 'Progress saved.' : 'Progress sent to the Focal Person for validation.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={save} aria-label={`${report ? 'Change my report' : 'Update progress'}: ${item.title}`}>
      <div role="group" aria-label="Quick choice" className="flex flex-wrap gap-2">
        {CHIPS.map((value) => (
          <button
            key={value}
            type="button"
            disabled={floor != null && value < floor}
            aria-pressed={percent === String(value)}
            onClick={() => { setPercent(String(value)); setError(''); }}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${percent === String(value) ? 'bg-[#087f73] text-white' : 'border border-[#b4c9c3] bg-white text-[#2e4a44] hover:bg-[#f3f8f6]'}`}
          >
            {value === 100 ? '100% done' : `${value}%`}
          </button>
        ))}
      </div>
      <label className="mt-3 block max-w-[180px] text-sm font-semibold text-[#2e4a44]">
        Progress (%)
        <input type="number" min={Math.max(1, floor ?? 1)} max="100" step="1" value={percent} onChange={(e) => setPercent(e.target.value)} className={field} />
      </label>
      <p className="mt-1 text-xs text-[#4a6660]">
        {floor == null ? 'How far the whole activity has got, from 1 to 100.' : `Already accepted: ${floor}%. Enter the new total, ${floor}% or more.`}
      </p>
      <label className="mt-3 block text-sm font-semibold text-[#2e4a44]">
        What was done
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />
      </label>
      {!isFocal && <p className="mt-2 text-xs text-[#4a6660]">The Focal Person checks your update before it counts towards the plan. You can change or withdraw it until then.</p>}
      {isFocal && <p className="mt-2 text-xs text-[#4a6660]">Your report counts straight away. At 100% the activity is marked completed.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : report ? 'Save changes' : 'Save progress'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}

// The Focal Person sets the status directly; no progress report is saved.
function StatusForm({ api, item, onSaved, onCancel }) {
  const [status, setStatus] = useState(item.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      onSaved(`Status of "${item.title}" is now ${STATUS_TEXT[status]}.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} aria-label={`Change status: ${item.title}`}>
      <label className="block max-w-xs text-sm font-semibold text-[#2e4a44]">
        Activity status
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
          {Object.entries(STATUS_TEXT).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      <p className="mt-2 text-xs text-[#4a6660]">
        This changes the status only; no progress report is saved. Validated reports already move the status on by themselves.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy || status === item.status} className={primaryButton}>{busy ? 'Saving…' : 'Save status'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}

// The team member's own report while it waits: change it or withdraw it.
function MyWaitingReport({ api, item, onEdit, onSaved }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function withdraw() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}/updates/${item.pending_update_id}`, { method: 'DELETE' });
      onSaved('Report withdrawn.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] p-3 text-sm">
      <p className="font-semibold text-[#8a4b08]">Your report of {item.pending_progress_percent}% is waiting for the Focal Person.</p>
      {item.pending_notes && <p className="mt-0.5 italic text-[#4d6660]">“{item.pending_notes}”</p>}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {confirming ? (
          <>
            <span className="self-center text-[#8f2b1c]">Withdraw this report?</span>
            <button type="button" disabled={busy} onClick={withdraw} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">{busy ? 'Withdrawing…' : 'Yes, withdraw'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" onClick={onEdit} className={secondaryButton}>Change my report</button>
            <button type="button" onClick={() => setConfirming(true)} className={`${secondaryButton} text-[#8f2b1c]`}>Withdraw</button>
          </>
        )}
      </div>
    </div>
  );
}

function UpdateHistory({ api, item }) {
  const [state, setState] = useState({ loading: true, updates: [], error: '' });
  useEffect(() => {
    let active = true;
    api(`/cqi/actions/${item.id}/updates`)
      .then((updates) => { if (active) setState({ loading: false, updates: Array.isArray(updates) ? updates : [], error: '' }); })
      .catch((err) => { if (active) setState({ loading: false, updates: [], error: err.message }); });
    return () => { active = false; };
  }, [api, item.id]);
  if (state.loading) return <p role="status" className="mt-3 text-sm text-[#4a6660]">Loading history…</p>;
  if (state.error) return <p role="alert" className="mt-3 text-sm text-red-700">{state.error}</p>;
  if (!state.updates.length) return <p className="mt-3 text-sm text-[#4a6660]">No progress reported yet.</p>;
  return (
    <ol aria-label={`Progress history: ${item.title}`} className="mt-3 space-y-3 border-l-2 border-[#e0e9e6] pl-4">
      {state.updates.map((u) => {
        const badge = UPDATE_STATUS[u.validation_status] ?? { label: u.validation_status, className: 'bg-[#edf2f0]' };
        return (
          <li key={u.id} className="text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <b className="text-[#17322d]">{u.progress_percent}%</b>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge.className}`}>{badge.label}</span>
              <span className="text-xs text-[#4a6660]">by {u.updated_by_name || 'unknown'}, {formatDate(u.created_at)}</span>
            </p>
            {u.notes && <p className="mt-0.5 text-[#2e4a44]">{u.notes}</p>}
            {u.review_notes && (
              <p className="mt-1 rounded bg-[#fdf3f1] px-2 py-1 text-xs text-[#8f2b1c]">
                Feedback from {u.reviewed_by_name || 'the Focal Person'}: {u.review_notes}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ActivityRow({ api, item, objectiveLabel, now, isFocal, currentUserId, canReport, canChangeStatus, onSaved }) {
  const [open, setOpen] = useState(null); // 'update' | 'edit' | 'history' | null
  const myWaiting = Boolean(item.pending_update_id) && String(item.pending_reported_by) === String(currentUserId);
  const done = (message) => { setOpen(null); onSaved(message); };
  const late = overdueDays(item, now);
  return (
    <li className="rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[#4a6660]">
            <span className="font-mono">{item.reference_no}</span>{objectiveLabel ? ` · ${objectiveLabel}` : ''}
          </p>
          <p className="mt-0.5 font-semibold text-[#17322d]">{item.title}</p>
          <p className="mt-0.5 text-sm text-[#4d6660]">
            {item.assigned_to_name || 'Unassigned'}
            {item.due_date && <> · due {formatDate(item.due_date)}</>}
            {' · '}
            {late
              ? <span className="font-semibold text-[#a33a28]">overdue by {late} day{late === 1 ? '' : 's'}</span>
              : STATUS_TEXT[item.status] || item.status}
          </p>
        </div>
        <div className="flex gap-2">
          {canReport && !myWaiting && (
            <button type="button" onClick={() => setOpen(open === 'update' ? null : 'update')} className={primaryButton}>
              Update progress
            </button>
          )}
          <button
            type="button"
            aria-label={`History: ${item.title}`}
            onClick={() => setOpen(open === 'history' ? null : 'history')}
            className={`${secondaryButton} inline-flex items-center gap-1.5`}
          >
            <History aria-hidden="true" className="h-4 w-4" /> History
          </button>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1"><ProgressBar item={item} /></div>
        <p className="w-72 shrink-0 text-right text-sm text-[#2e4a44]">{progressText(item, isFocal)}</p>
      </div>
      {canReport && myWaiting && open !== 'edit' && (
        <MyWaitingReport api={api} item={item} onEdit={() => setOpen('edit')} onSaved={done} />
      )}
      {(open === 'update' || open === 'edit') && (
        <PopUp onClose={() => setOpen(null)} labelledBy={`progress-title-${item.id}`} className="w-[min(640px,95vw)]">
          <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-4">
            <div className="min-w-0">
              <h4 id={`progress-title-${item.id}`} className="text-lg font-semibold text-[#17322d]">
                {open === 'edit' ? 'Change my report' : 'Update progress'}
              </h4>
              <p className="text-sm text-[#4a6660]">{item.reference_no} · {item.title}</p>
            </div>
            <CloseButton onClick={() => setOpen(null)} />
          </div>
          <div className="px-5 py-4">
            <UpdateForm
              api={api}
              item={item}
              isFocal={isFocal}
              report={open === 'edit' ? { id: item.pending_update_id, progress_percent: item.pending_progress_percent, notes: item.pending_notes } : undefined}
              onCancel={() => setOpen(null)}
              onSaved={done}
            />
            {canChangeStatus && open === 'update' && (
              <details className="mt-5 border-t border-[#e0e9e6] pt-4">
                <summary className="cursor-pointer text-sm font-semibold text-[#087f73]">Put on hold, block or cancel instead</summary>
                <div className="mt-3"><StatusForm api={api} item={item} onCancel={() => setOpen(null)} onSaved={done} /></div>
              </details>
            )}
          </div>
        </PopUp>
      )}
      {open === 'history' && <UpdateHistory api={api} item={item} />}
    </li>
  );
}

export default function ProgressTab({
  api, plan, actions, loading, error, objectives, currentUserId, isFocal, isTeamMember, actionsPath, onChanged,
  pdsaCycles = []
}) {
  const [filter, setFilter] = useState('all');
  const [message, setMessage] = useState('');
  const [now] = useState(() => Date.now());
  const implementing = plan.approval_status === 'approved';
  const summary = summarise(actions, now);
  const objectiveLabel = new Map(objectives.map((o, i) => [String(o.id), `Objective ${i + 1}`]));
  const mine = actions.filter((a) => String(a.assigned_to) === String(currentUserId));
  const shown = filter === 'mine' ? mine : actions;
  const completed = ['completed', 'closed'].includes(plan.implementation_status);
  const queue = isFocal && implementing ? actions.filter((a) => a.pending_update_id) : [];
  const canReport = (item) => implementing && !completed && (isFocal || (isTeamMember && String(item.assigned_to) === String(currentUserId)));

  const changed = (text) => {
    setMessage(text);
    onChanged();
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-semibold text-[#17322d]">Progress</h3>
        <p className="text-sm text-[#4a6660]">
          Team members report progress on their activities. Their reports count once the Focal Person validates them;
          the Focal Person&apos;s own reports count straight away as self-reported.
        </p>
      </div>

      {!implementing && (
        <p role="note" className="rounded-xl border border-[#c8daf3] bg-[#f2f7fd] p-4 text-sm text-[#1d4f91]">
          {plan.approval_status === 'rejected'
            ? 'This plan was rejected, so no progress is recorded.'
            : 'Progress reporting starts once the plan is approved. Until then, plan the activities in the '}
          {plan.approval_status !== 'rejected' && <Link to={actionsPath} className="font-semibold underline">Action Plans tab</Link>}
          {plan.approval_status !== 'rejected' && '.'}
        </p>
      )}

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card
          label="Accepted progress"
          value={implementing ? `${summary.total}%` : '–'}
          note={implementing ? `${summary.validated}% validated · ${summary.selfReported}% self-reported` : 'Starts after approval'}
        />
        <Card
          label={isFocal ? 'Waiting for you' : 'Waiting for validation'}
          value={summary.waiting}
          note={isFocal ? 'Team member reports to validate' : 'Reports the Focal Person has not checked yet'}
          tone={summary.waiting && isFocal ? 'warn' : undefined}
        />
        <Card
          label="Activities"
          value={actions.length}
          note={['completed', 'in_progress', 'pending', 'blocked']
            .filter((s) => summary.byStatus[s])
            .map((s) => `${summary.byStatus[s]} ${STATUS_TEXT[s]}`)
            .join(' · ') || 'None yet'}
        />
        <Card label="Overdue" value={summary.overdue} note="Past due date, not completed" tone={summary.overdue ? 'alert' : undefined} />
      </div>

      {queue.length > 0 && (
        <section aria-labelledby="queue-title" className="rounded-xl border border-[#f1d6a4] bg-[#fff8ec] p-4">
          <h4 id="queue-title" className="font-semibold text-[#8a4b08]">Waiting for your validation</h4>
          <p className="text-xs text-[#8a6a3c]">Only the Focal Person sees this list.</p>
          <ul className="mt-3 space-y-3">
            {queue.map((item) => (
              <ReviewItem key={item.pending_update_id} api={api} item={item} now={now} onDone={changed} />
            ))}
          </ul>
        </section>
      )}

      <PdsaSummary actions={actions} cycles={pdsaCycles} actionsPath={actionsPath} />

      <section aria-labelledby="activities-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 id="activities-title" className="font-semibold text-[#17322d]">All activities</h4>
          {mine.length > 0 && (
            <div role="group" aria-label="Filter activities" className="flex gap-1">
              {[['all', 'All'], ['mine', 'Assigned to me']].map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === id ? 'bg-[#087f73] text-white' : 'border border-[#b4c9c3] bg-white text-[#2e4a44]'}`}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
        </div>
        {loading && <p role="status" className="text-sm text-[#4a6660]">Loading activities…</p>}
        {!loading && !shown.length && (
          <p className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-6 text-center text-sm text-[#4a6660]">
            No activities yet. Add them in the <Link to={actionsPath} className="font-semibold text-[#087f73] underline">Action Plans tab</Link>.
          </p>
        )}
        <ul className="space-y-3">
          {shown.map((item) => (
            <ActivityRow
              key={item.id}
              api={api}
              item={item}
              objectiveLabel={objectiveLabel.get(String(item.objective_id))}
              now={now}
              isFocal={isFocal}
              currentUserId={currentUserId}
              canReport={canReport(item)}
              canChangeStatus={implementing && !completed && isFocal}
              onSaved={changed}
            />
          ))}
        </ul>
        <ul aria-label="Legend" className="flex flex-wrap gap-4 pt-1 text-xs text-[#4a6660]">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full bg-[#087f73]" /> Validated</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full bg-[#6dbfb1]" /> Self-reported by the Focal Person</li>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded-full border border-[#d9a441]" style={{ backgroundImage: 'repeating-linear-gradient(45deg, #fbe3b3 0 4px, #fff4e0 4px 8px)' }} />
            Reported, waiting for validation (not counted yet)
          </li>
        </ul>
      </section>
    </div>
  );
}
