import { useState } from 'react';
import { STAGE_LABELS } from '../../lib/planStatus.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

const EVENT_TEXT = {
  submitted: { label: 'Submitted', tone: 'text-[#1d4f91]' },
  approve: { label: 'Approved', tone: 'text-[#064b3e]' },
  request_revision: { label: 'Returned for revision', tone: 'text-[#8a4b08]' },
  reject: { label: 'Rejected', tone: 'text-[#8f2b1c]' },
  comment: { label: 'Comment', tone: 'text-[#4d6660]' }
};

// Day count for the current review stage; reviewers have due_days (5) per stage.
function stageTiming(stage) {
  if (!stage) return { days: 0, overdue: false };
  const now = Date.now();
  return {
    days: Math.max(1, Math.floor((now - new Date(stage.since).getTime()) / DAY_MS) + 1),
    overdue: now > new Date(stage.due_at).getTime()
  };
}

function nextReviewerText(stage, steps) {
  const next = steps.find((s) => s.step_order === stage.step_order + 1);
  return next ? `Approve and send to ${STAGE_LABELS[next.role_code] ?? 'the next reviewer'}` : 'Give final approval';
}

function DecisionPanel({ approval, onDecide }) {
  const [comments, setComments] = useState('');
  const [confirming, setConfirming] = useState(null);
  const [showReject, setShowReject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { stage, steps } = approval;
  const needsComment = (action) => action !== 'approve' && !comments.trim();

  const LABELS = {
    approve: nextReviewerText(stage, steps),
    request_revision: 'Return to Focal Person for revision',
    reject: 'Reject the plan'
  };

  async function decide(action) {
    if (needsComment(action)) {
      setError('Add a comment so the Focal Person knows what to fix.');
      setConfirming(null);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onDecide(action, comments.trim());
      setComments('');
      setConfirming(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const ask = (action) => {
    setError('');
    if (needsComment(action)) {
      setError(action === 'reject' ? 'Rejecting needs a comment explaining why.' : 'Add a comment so the Focal Person knows what to fix.');
      return;
    }
    setConfirming(action);
  };

  return (
    <section aria-labelledby="decision-title" className="rounded-xl border-2 border-[#087f73] bg-white p-5">
      <h3 id="decision-title" className="font-semibold text-[#17322d]">Your decision</h3>
      <p className="text-sm text-[#65857e]">
        Stage {stage.step_order} of {steps.length} · due by {formatDate(stage.due_at)} ({stage.due_days ?? 5}-day review period)
      </p>
      <label htmlFor="decision-comments" className="mt-4 block text-sm font-semibold text-[#2e4a44]">
        Comments <span className="font-normal text-[#65857e]">(required to return or reject)</span>
      </label>
      <textarea
        id="decision-comments"
        value={comments}
        onChange={(e) => setComments(e.target.value)}
        rows={4}
        className="mt-1 w-full rounded-lg border border-[#c9d8d4] p-3 text-sm focus:border-[#087f73] focus:outline-none"
      />

      {confirming ? (
        <div role="alertdialog" aria-labelledby="confirm-text" className="mt-4 rounded-lg bg-[#f3f8f6] p-4">
          <p id="confirm-text" className="text-sm font-semibold text-[#17322d]">
            {LABELS[confirming]}? This is recorded in the history and cannot be changed later.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => decide(confirming)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                confirming === 'reject' ? 'bg-[#a33a28]' : 'bg-[#087f73]'
              }`}
            >
              {busy ? 'Saving…' : 'Yes, confirm'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="rounded-lg border border-[#dde7e4] bg-white px-4 py-2 text-sm font-semibold text-[#4d6660]">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          <button type="button" onClick={() => ask('approve')} className="w-full rounded-lg bg-[#087f73] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#066a60]">
            {LABELS.approve}
          </button>
          <button type="button" onClick={() => ask('request_revision')} className="w-full rounded-lg border border-[#f1d6a4] bg-[#fff8ec] px-4 py-2.5 text-sm font-semibold text-[#8a4b08] hover:bg-[#fff1d9]">
            {LABELS.request_revision}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

      <p className="mt-3 text-xs leading-5 text-[#65857e]">
        Approving notifies the next reviewer. Returning notifies the Focal Person and unlocks editing.
      </p>

      <div className="mt-4 border-t border-[#edf2f0] pt-3">
        {showReject ? (
          <div className="space-y-2 text-xs text-[#65857e]">
            <p>
              Rejection closes the plan for good. Use it only when the plan should not continue at all,
              for example a duplicate. It needs a comment.
            </p>
            <button type="button" onClick={() => ask('reject')} className="rounded-lg border border-[#f3c3ba] px-3 py-1.5 text-sm font-semibold text-[#8f2b1c] hover:bg-[#fde8e4]">
              Reject the plan
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setShowReject(true)} className="text-sm font-semibold text-[#8f2b1c] hover:underline">
            Reject the plan instead
          </button>
        )}
      </div>
    </section>
  );
}

export default function PlanReview({ plan, approval, onDecide }) {
  if (!approval) return <p role="status" className="text-sm text-[#65857e]">Loading review history…</p>;

  const { stage, changes, timeline, version_no: versionNo, can_review: canReview } = approval;
  const { days, overdue } = stageTiming(stage);
  const events = [...timeline].reverse();

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-5">
        {stage && (
          <section className={`rounded-xl border p-5 ${overdue ? 'border-[#f3c3ba] bg-[#fdf3f1]' : 'border-[#c8daf3] bg-[#f2f7fd]'}`}>
            <p className="font-semibold text-[#17322d]">
              With the {STAGE_LABELS[stage.role_code] ?? 'reviewer'} · {overdue ? 'over the 5-day limit' : `day ${days} of ${stage.due_days ?? 5}`}
            </p>
            <p className="text-sm text-[#4d6660]">Due by {formatDate(stage.due_at)}. Version {versionNo} is under review.</p>
          </section>
        )}

        {versionNo > 1 && (
          <section className="rounded-xl border border-[#dde7e4] bg-white p-5">
            <h3 className="font-semibold text-[#17322d]">What changed in version {versionNo}</h3>
            <p className="text-sm text-[#65857e]">Compared with version {versionNo - 1}, the one that was returned.</p>
            {changes.length ? (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[#2e4a44]">
                {changes.map((change) => <li key={change}>{change}</li>)}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#4d6660]">No changes to objectives or activities.</p>
            )}
          </section>
        )}

        <section className="rounded-xl border border-[#dde7e4] bg-white p-5">
          <h3 className="font-semibold text-[#17322d]">Review history</h3>
          {events.length ? (
            <ol className="mt-4 space-y-4 border-l-2 border-[#edf2f0] pl-4">
              {events.map((event, index) => {
                const text = EVENT_TEXT[event.type] ?? { label: event.type, tone: 'text-[#4d6660]' };
                return (
                  <li key={`${event.created_at}-${index}`}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#65857e]">
                      Version {event.version_no} · {formatDate(event.created_at)}
                    </p>
                    <p className="text-sm">
                      <span className={`font-semibold ${text.tone}`}>{text.label}</span>{' '}
                      <span className="text-[#4d6660]">
                        by {event.actor_name}
                        {event.type === 'submitted' ? ' (Focal Person)' : event.role_code ? ` (${STAGE_LABELS[event.role_code]})` : ''}
                      </span>
                    </p>
                    {event.comments && (
                      <p className="mt-1 whitespace-pre-line rounded-lg bg-[#f7faf9] p-3 text-sm text-[#2e4a44]">{event.comments}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-[#65857e]">
              {plan.approval_status === 'draft' ? 'Not submitted yet. History starts when the Focal Person submits the plan.' : 'No review activity yet.'}
            </p>
          )}
        </section>
      </div>

      <div>
        {canReview && stage ? (
          <DecisionPanel key={`${versionNo}-${stage.step_order}`} approval={approval} onDecide={onDecide} />
        ) : (
          <section className="rounded-xl border border-[#dde7e4] bg-white p-5 text-sm text-[#4d6660]">
            <h3 className="font-semibold text-[#17322d]">Decisions</h3>
            <p className="mt-2">
              {stage
                ? `Only the ${STAGE_LABELS[stage.role_code] ?? 'reviewer'} for this plan can decide at this stage. You can follow the history here.`
                : 'There is no decision waiting on this plan.'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
