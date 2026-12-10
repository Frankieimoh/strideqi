import { useState } from 'react';
import { Link } from 'react-router-dom';
import { reviewerName } from '../../lib/planStatus.js';
import { CATEGORY_LABEL } from '../../lib/rootCauses.js';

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
  return next ? `Approve and send to the ${reviewerName(next)}` : 'Give final approval';
}

// Each priority cause with the activities linked to it: the reviewer's main
// question is whether the activities fix the real causes.
function CauseCoverage({ causes, actions, causesPath }) {
  const priority = causes.filter((c) => c.is_priority);
  const others = causes.length - priority.length;
  const activitiesFor = (cause) => actions.filter((a) => (a.root_cause_ids || []).map(String).includes(String(cause.id)));

  return (
    <section className="rounded-xl border border-[#cddcd7] bg-white p-5">
      <h3 className="font-semibold text-[#17322d]">Do the activities fix the real causes?</h3>
      <p className="text-sm text-[#4a6660]">
        Each priority cause and the activities linked to it. <Link to={causesPath} className="font-semibold text-[#087f73] hover:underline">See the full fishbone</Link>.
      </p>
      {priority.length ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-[#e0e9e6]">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                <th scope="col" className="px-3 py-2 font-semibold">Priority cause</th>
                <th scope="col" className="px-3 py-2 font-semibold">Category</th>
                <th scope="col" className="px-3 py-2 font-semibold">Activities</th>
              </tr>
            </thead>
            <tbody>
              {priority.map((cause) => {
                const list = activitiesFor(cause);
                return (
                  <tr key={cause.id} className="border-t border-[#e0e9e6] align-top">
                    <td className="px-3 py-2.5"><strong className="text-[#4d6660]">{cause.code}</strong> {cause.statement}</td>
                    <td className="px-3 py-2.5 text-xs text-[#4d6660]">{CATEGORY_LABEL[cause.category]}</td>
                    <td className="px-3 py-2.5">
                      {list.length
                        ? <ul className="space-y-0.5">{list.map((a) => <li key={a.id}>{a.title}</li>)}</ul>
                        : <span className="font-semibold text-[#8a4b08]">No activity. Consider returning the plan.</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-[#8a4b08]">No priority causes recorded{causes.length ? '' : ' (this plan was written before root causes were added)'}.</p>
      )}
      {others > 0 && <p className="mt-2 text-xs text-[#4a6660]">{others} other {others === 1 ? 'cause was' : 'causes were'} listed but not chosen as priority.</p>}
    </section>
  );
}

function DecisionPanel({ approval, causes, onDecide }) {
  const [comments, setComments] = useState('');
  const [aboutCause, setAboutCause] = useState('');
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
      await onDecide(action, comments.trim(), action === 'approve' ? null : aboutCause || null);
      setComments('');
      setAboutCause('');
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
      <p className="text-sm text-[#4a6660]">
        Stage {stage.step_order} of {steps.length} · due by {formatDate(stage.due_at)} ({stage.due_days ?? 5}-day review period)
      </p>
      {causes.length > 0 && (
        <>
          <label htmlFor="decision-cause" className="mt-4 block text-sm font-semibold text-[#2e4a44]">
            About a root cause? <span className="font-normal text-[#4a6660]">(optional, when returning)</span>
          </label>
          <select
            id="decision-cause"
            value={aboutCause}
            onChange={(e) => setAboutCause(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white p-2.5 text-sm focus:border-[#087f73] focus:outline-none"
          >
            <option value="">The whole plan</option>
            {causes.map((c) => (
              <option key={c.id} value={c.id}>{c.code} {c.statement.length > 70 ? `${c.statement.slice(0, 70)}…` : c.statement}</option>
            ))}
          </select>
        </>
      )}
      <label htmlFor="decision-comments" className="mt-4 block text-sm font-semibold text-[#2e4a44]">
        Comments <span className="font-normal text-[#4a6660]">(required to return or reject)</span>
      </label>
      <textarea
        id="decision-comments"
        value={comments}
        onChange={(e) => setComments(e.target.value)}
        rows={4}
        className="mt-1 w-full rounded-lg border border-[#b4c9c3] p-3 text-sm focus:border-[#087f73] focus:outline-none"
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
            <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="rounded-lg border border-[#cddcd7] bg-white px-4 py-2 text-sm font-semibold text-[#4d6660]">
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

      <p className="mt-3 text-xs leading-5 text-[#4a6660]">
        Approving notifies the next reviewer. Returning notifies the Focal Person and unlocks editing.
      </p>

      <div className="mt-4 border-t border-[#e0e9e6] pt-3">
        {showReject ? (
          <div className="space-y-2 text-xs text-[#4a6660]">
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

export default function PlanReview({ plan, approval, causes = [], actions = [], causesPath, onDecide }) {
  if (!approval) return <p role="status" className="text-sm text-[#4a6660]">Loading review history…</p>;

  const { stage, changes, timeline, version_no: versionNo, can_review: canReview } = approval;
  const { days, overdue } = stageTiming(stage);
  const events = [...timeline].reverse();

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-5">
        <CauseCoverage causes={causes} actions={actions} causesPath={causesPath} />

        {stage && (
          <section className={`rounded-xl border p-5 ${overdue ? 'border-[#f3c3ba] bg-[#fdf3f1]' : 'border-[#c8daf3] bg-[#f2f7fd]'}`}>
            <p className="font-semibold text-[#17322d]">
              With the {reviewerName(stage)} · {overdue ? `over the ${stage.due_days ?? 5}-day limit` : `day ${days} of ${stage.due_days ?? 5}`}
            </p>
            <p className="text-sm text-[#4d6660]">Due by {formatDate(stage.due_at)}. Version {versionNo} is under review.</p>
          </section>
        )}

        {versionNo > 1 && (
          <section className="rounded-xl border border-[#cddcd7] bg-white p-5">
            <h3 className="font-semibold text-[#17322d]">What changed in version {versionNo}</h3>
            <p className="text-sm text-[#4a6660]">Compared with version {versionNo - 1}, the one that was returned.</p>
            {changes.length ? (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[#2e4a44]">
                {changes.map((change) => <li key={change}>{change}</li>)}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#4d6660]">No changes to objectives or activities.</p>
            )}
          </section>
        )}

        <section className="rounded-xl border border-[#cddcd7] bg-white p-5">
          <h3 className="font-semibold text-[#17322d]">Review history</h3>
          {events.length ? (
            <ol className="mt-4 space-y-4 border-l-2 border-[#e0e9e6] pl-4">
              {events.map((event, index) => {
                const text = EVENT_TEXT[event.type] ?? { label: event.type, tone: 'text-[#4d6660]' };
                return (
                  <li key={`${event.created_at}-${index}`}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">
                      Version {event.version_no} · {formatDate(event.created_at)}
                    </p>
                    <p className="text-sm">
                      <span className={`font-semibold ${text.tone}`}>{text.label}</span>{' '}
                      <span className="text-[#4d6660]">
                        by {event.actor_name}
                        {event.type === 'submitted' ? ' (Focal Person)' : event.role_code ? ` (${reviewerName(event)})` : ''}
                      </span>
                    </p>
                    {event.root_cause_statement && (
                      <p className="mt-1 text-xs font-semibold text-[#8a4b08]">About the root cause: {event.root_cause_statement}</p>
                    )}
                    {event.comments && (
                      <p className="mt-1 whitespace-pre-line rounded-lg bg-[#f7faf9] p-3 text-sm text-[#2e4a44]">{event.comments}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-[#4a6660]">
              {plan.is_example
                ? 'The example plan was not sent through review. In a real plan, every submission and decision is listed here.'
                : plan.approval_status === 'draft' ? 'Not submitted yet. History starts when the Focal Person submits the plan.' : 'No review activity yet.'}
            </p>
          )}
        </section>
      </div>

      <div>
        {canReview && stage ? (
          <DecisionPanel key={`${versionNo}-${stage.step_order}`} approval={approval} causes={causes} onDecide={onDecide} />
        ) : (
          <section className="rounded-xl border border-[#cddcd7] bg-white p-5 text-sm text-[#4d6660]">
            <h3 className="font-semibold text-[#17322d]">Decisions</h3>
            <p className="mt-2">
              {stage
                ? stage.reviewer_missing
                  ? `Nobody holds the ${reviewerName(stage)} role for this plan yet, so the Super Administrator can decide at this stage. You can follow the history here.`
                  : `Only the ${reviewerName(stage)} for this plan can decide at this stage. You can follow the history here.`
                : 'There is no decision waiting on this plan.'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
