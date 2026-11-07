import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Circle, Pencil } from 'lucide-react';
import { STAGE_LABELS } from '../../lib/planStatus.js';

const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function StatCard({ label, value, note, warn }) {
  return (
    <div className="rounded-xl border border-[#dde7e4] bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#65857e]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#17322d]">{value}</p>
      {note && <p className={`mt-1 text-xs ${warn ? 'font-semibold text-[#8a4b08]' : 'text-[#65857e]'}`}>{note}</p>}
    </div>
  );
}

function ProblemStatement({ plan, canEdit, onSave }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const editing = draft !== null;

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave(draft.trim());
      setDraft(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl border border-[#dde7e4] bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-[#17322d]">Problem statement</h3>
        {canEdit && !editing && (
          <button
            type="button"
            onClick={() => setDraft(plan.description || '')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#dde7e4] px-3 py-1.5 text-sm font-semibold text-[#087f73] hover:bg-[#f3f8f6]"
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
          </button>
        )}
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-3 space-y-3">
          <label htmlFor="problem-statement" className="block text-sm text-[#4d6660]">
            Describe the gap: which clients, how big, and since when.
          </label>
          <textarea
            id="problem-statement"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-[#c9d8d4] p-3 text-sm focus:border-[#087f73] focus:outline-none"
          />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-[#dde7e4] px-4 py-2 text-sm font-semibold text-[#4d6660]">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[#2e4a44]">
          {plan.description?.trim() || <span className="italic text-[#8aa39d]">No problem statement yet.</span>}
        </p>
      )}
    </section>
  );
}

function Checklist({ checklist, canSubmit, isResubmit, onSubmit, submitting, submitError }) {
  return (
    <section aria-labelledby="checklist-title" className="self-start rounded-xl border border-[#dde7e4] bg-white p-5">
      <h3 id="checklist-title" className="font-semibold text-[#17322d]">
        {isResubmit ? 'Ready to resubmit?' : 'Ready to submit?'}
      </h3>
      <p className="text-sm text-[#65857e]">{checklist.passed} of {checklist.total} checks passed</p>
      <ul className="mt-4 space-y-3">
        {checklist.checks.map((check) => (
          <li key={check.key} className="flex gap-2.5 text-sm">
            {check.ok
              ? <CheckCircle2 aria-label="Passed" className="mt-0.5 h-4 w-4 shrink-0 text-[#087f73]" />
              : <Circle aria-label="Not yet" className="mt-0.5 h-4 w-4 shrink-0 text-[#c98a2a]" />}
            <div>
              <p className={check.ok ? 'text-[#2e4a44]' : 'font-semibold text-[#17322d]'}>{check.label}</p>
              {check.issues.map((issue) => (
                <p key={issue} className="text-xs text-[#8a4b08]">{issue}</p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {canSubmit && (
        <div className="mt-5 border-t border-[#edf2f0] pt-4">
          <button
            type="button"
            onClick={onSubmit}
            disabled={!checklist.ready || submitting}
            className="w-full rounded-lg bg-[#087f73] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]"
          >
            {submitting ? 'Submitting…' : isResubmit ? 'Resubmit to LGA review' : 'Submit for LGA review'}
          </button>
          {submitError && <p role="alert" className="mt-2 text-sm text-red-700">{submitError}</p>}
          <p className="mt-2 text-xs leading-5 text-[#65857e]">
            The button unlocks when every check passes. Editing locks while the plan is in review.
            {isResubmit && ' The LGA CQI Supervisor will see what changed since the last version.'}
          </p>
        </div>
      )}
    </section>
  );
}

export default function PlanOverview({
  plan,
  approval,
  objectivesCount,
  actions,
  canEdit,
  canSubmit,
  reviewPath,
  onSaveDescription,
  onSubmit,
  submitting,
  submitError
}) {
  const returned = plan.approval_status === 'revision_required';
  const lastReturn = returned
    ? [...(approval?.timeline || [])].reverse().find((e) => e.type === 'request_revision')
    : null;
  const checklist = approval?.checklist;
  const unowned = actions.filter((a) => !a.assigned_to || !a.due_date).length;
  const smartIssues = checklist?.checks.find((c) => c.key === 'objectives_smart')?.issues.length ?? 0;
  const implementing = plan.approval_status === 'approved';
  const progress = Number(plan.accepted_progress);
  const showChecklist = checklist && ['draft', 'revision_required'].includes(plan.approval_status);

  return (
    <div className="space-y-5">
      {lastReturn && (
        <section role="note" className="rounded-xl border border-[#f1d6a4] bg-[#fff8ec] p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex items-center gap-2 font-semibold text-[#8a4b08]">
              <AlertTriangle aria-hidden="true" className="h-4 w-4" />
              Returned by the {STAGE_LABELS[lastReturn.role_code] ?? 'reviewer'} on {formatDate(lastReturn.created_at)}: please address this before resubmitting
            </p>
            <Link to={reviewPath} className="text-sm font-semibold text-[#087f73] hover:underline">See full review history</Link>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-[#5c3a0b]">{lastReturn.comments}</p>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <ProblemStatement key={plan.id} plan={plan} canEdit={canEdit} onSave={onSaveDescription} />

          <dl className="grid gap-4 rounded-xl border border-[#dde7e4] bg-white p-5 text-sm sm:grid-cols-2">
            {[
              ['Facility', plan.facility_name],
              ['LGA · State', [plan.lga_name, plan.state_name].filter(Boolean).join(' · ')],
              ['Created', `${formatDate(plan.created_at)}${approval?.version_no ? ` · version ${approval.version_no}` : ''}`],
              ['Last updated', formatDate(plan.updated_at)]
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#65857e]">{term}</dt>
                <dd className="mt-0.5 text-[#17322d]">{value || '–'}</dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="SMART objectives"
              value={objectivesCount}
              note={smartIssues ? `${smartIssues} need${smartIssues === 1 ? 's' : ''} attention` : objectivesCount ? 'All pass SMART review' : 'None yet'}
              warn={smartIssues > 0}
            />
            <StatCard
              label="Activities"
              value={actions.length}
              note={unowned ? `${unowned} missing an owner or due date` : actions.length ? 'All have owners and dates' : 'None yet'}
              warn={unowned > 0}
            />
            <StatCard
              label="Progress"
              value={implementing && Number.isFinite(progress) ? `${Math.round(progress)}%` : '–'}
              note={implementing ? 'Validated and self-reported updates' : 'Starts after approval'}
            />
          </div>
        </div>

        {showChecklist ? (
          <Checklist
            checklist={checklist}
            canSubmit={canSubmit}
            isResubmit={returned || Boolean(approval?.version_no)}
            onSubmit={onSubmit}
            submitting={submitting}
            submitError={submitError}
          />
        ) : (
          <section className="self-start rounded-xl border border-[#dde7e4] bg-white p-5 text-sm text-[#4d6660]">
            <h3 className="font-semibold text-[#17322d]">Where the plan is</h3>
            <p className="mt-2">
              {approval?.stage
                ? `With the ${STAGE_LABELS[approval.stage.role_code] ?? 'reviewer'}, due by ${formatDate(approval.stage.due_at)}.`
                : implementing
                  ? 'Approved. The team reports progress on their activities in the Progress tab.'
                  : plan.approval_status === 'rejected'
                    ? 'This plan was rejected and is closed.'
                    : 'Loading…'}
            </p>
            <Link to={reviewPath} className="mt-3 inline-block font-semibold text-[#087f73] hover:underline">Open review history</Link>
          </section>
        )}
      </div>
    </div>
  );
}
