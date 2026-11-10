import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Circle, Lightbulb, Plus, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { SMART_CRITERIA, smartCheck, formatValue, formatLongDate } from '../../lib/smart.js';
import { coachObjective } from '../../lib/smartCoach.js';

const UNITS = [
  ['Percent', 'Percent (%)'],
  ['Number', 'Number'],
  ['Minutes', 'Minutes'],
  ['Hours', 'Hours'],
  ['Days', 'Days'],
  ['Weeks', 'Weeks'],
  ['Months', 'Months']
];

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const toForm = (item) => ({
  statement: item?.statement || '',
  baseline: item?.baseline == null ? '' : String(Number(item.baseline)),
  target: item?.target == null ? '' : String(Number(item.target)),
  unit: item?.unit === '%' ? 'Percent' : item?.unit || 'Percent',
  target_date: item?.target_date ? String(item.target_date).slice(0, 10) : '',
  feasibility_evidence: item?.feasibility_evidence || '',
  relevance_rationale: item?.relevance_rationale || ''
});

const toPayload = (form) => ({
  statement: form.statement.trim(),
  baseline: form.baseline === '' ? null : Number(form.baseline),
  target: form.target === '' ? null : Number(form.target),
  unit: form.unit.trim() || null,
  target_date: form.target_date || null,
  feasibility_evidence: form.feasibility_evidence.trim() || null,
  relevance_rationale: form.relevance_rationale.trim() || null
});

function SmartBadges({ checks }) {
  return (
    <ul aria-label="SMART check" className="flex gap-1">
      {SMART_CRITERIA.map((c) => (
        <li
          key={c.key}
          title={`${c.label}: ${checks?.[c.key] ? 'passes' : 'needs work'}`}
          className={`flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
            checks?.[c.key] ? 'bg-[#d9efe9] text-[#064b3e]' : 'bg-[#fff1d9] text-[#8a4b08]'
          }`}
        >
          <span aria-hidden="true">{c.letter}</span>
          <span className="sr-only">{c.label} {checks?.[c.key] ? 'passes' : 'needs work'}</span>
        </li>
      ))}
    </ul>
  );
}

function CoachNote({ note }) {
  const Icon = note.level === 'problem' ? AlertTriangle : Lightbulb;
  return (
    <li className={`flex gap-1.5 text-xs leading-5 ${note.level === 'problem' ? 'text-[#8a4b08]' : 'text-[#4d6660]'}`}>
      <Icon aria-label={note.level === 'problem' ? 'To fix' : 'Suggestion'} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{note.text}</span>
    </li>
  );
}

// Rules (ticks) decide whether the plan can be submitted; the coach's notes are advice.
function CoachPanel({ form, planTitle, onUse }) {
  const { checks, score } = smartCheck(form);
  const coach = coachObjective(form, { planTitle });
  return (
    <section aria-labelledby="coach-title" className="rounded-xl border border-[#cddcd7] bg-[#f7faf9] p-4">
      <h4 id="coach-title" className="text-sm font-semibold text-[#17322d]">SMART check and coach</h4>
      <p className="text-xs text-[#4a6660]">{score} of 5 rules pass. {coach.summary}</p>
      <ul className="mt-3 space-y-3">
        {SMART_CRITERIA.map((c) => (
          <li key={c.key} className="text-sm">
            <div className="flex gap-2">
              {checks[c.key]
                ? <CheckCircle2 aria-label="Rule passes" className="mt-0.5 h-4 w-4 shrink-0 text-[#087f73]" />
                : <Circle aria-label="Rule not met" className="mt-0.5 h-4 w-4 shrink-0 text-[#b7791f]" />}
              <p className={checks[c.key] ? 'text-[#2e4a44]' : 'font-semibold text-[#17322d]'}>{c.label}</p>
            </div>
            {coach.criteria[c.key].notes.length > 0 && (
              <ul className="ml-6 mt-1 space-y-1">
                {coach.criteria[c.key].notes.map((note) => <CoachNote key={note.text} note={note} />)}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {coach.suggested_statement && (
        <div className="mt-4 rounded-lg border border-[#cddcd7] bg-white p-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Suggested wording</p>
          <p className="mt-1 text-[#17322d]">{coach.suggested_statement}</p>
          <button type="button" onClick={() => onUse(coach.suggested_statement)} className="mt-2 font-semibold text-[#087f73] hover:underline">
            Use this wording
          </button>
        </div>
      )}
      <p className="mt-3 text-[11px] leading-4 text-[#5f7a74]">
        The coach runs on this computer and needs no internet. Ticks are the rules needed to submit; notes are advice.
      </p>
    </section>
  );
}

function AiPanel({ enabled, result, busy, error, onAsk, onUse, disabled }) {
  if (!enabled) {
    return (
      <p className="rounded-xl border border-dashed border-[#b4c9c3] p-4 text-xs leading-5 text-[#4a6660]">
        AI suggestions are not switched on for this system. The coach above works without them.
      </p>
    );
  }
  return (
    <section aria-labelledby="ai-title" className="rounded-xl border border-[#c8daf3] bg-[#f5f9fe] p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 id="ai-title" className="flex items-center gap-1.5 text-sm font-semibold text-[#1d4f91]">
          <Sparkles aria-hidden="true" className="h-4 w-4" /> AI suggestions
        </h4>
        <button type="button" onClick={onAsk} disabled={busy || disabled} className="rounded-lg border border-[#a9c4ea] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d4f91] hover:bg-[#eaf2fc] disabled:opacity-60">
          {busy ? 'Checking…' : result ? 'Check again' : 'Get suggestions'}
        </button>
      </div>
      <p className="mt-1 text-xs text-[#4d6a91]">
        Reads only this objective and the plan title. Advice only: you decide what to keep.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {result && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-[#17322d]">{result.summary}</p>
          <ul className="space-y-1.5">
            {SMART_CRITERIA.map((c) => {
              const item = result.criteria[c.key];
              return (
                <li key={c.key} className="flex gap-2">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold ${item.ok ? 'bg-[#d9efe9] text-[#064b3e]' : 'bg-[#fff1d9] text-[#8a4b08]'}`}>
                    {c.letter}
                  </span>
                  <span className="text-[#2e4a44]">{item.comment}</span>
                </li>
              );
            })}
          </ul>
          {result.suggested_statement && (
            <div className="rounded-lg border border-[#c8daf3] bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#4d6a91]">Suggested wording</p>
              <p className="mt-1 text-[#17322d]">{result.suggested_statement}</p>
              <button type="button" onClick={() => onUse(result.suggested_statement)} className="mt-2 text-sm font-semibold text-[#087f73] hover:underline">
                Use this wording
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Editor({ api, plan, item, aiEnabled, onCancel, onSaved }) {
  const [form, setForm] = useState(() => toForm(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState({ result: null, busy: false, error: '' });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api(item ? `/cqi/objectives/${item.id}` : `/cqi/plans/${plan.id}/objectives`, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify(toPayload(form))
      });
      onSaved({ ...data.objective, smart_review: data.smart_review }, Boolean(item));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function askAi() {
    setAi({ result: ai.result, busy: true, error: '' });
    try {
      const result = await api(`/cqi/plans/${plan.id}/smart-ai`, { method: 'POST', body: JSON.stringify(toPayload(form)) });
      setAi({ result, busy: false, error: '' });
    } catch (err) {
      setAi({ result: ai.result, busy: false, error: err.message });
    }
  }

  return (
    <form onSubmit={save} aria-label={item ? 'Edit objective' : 'New objective'} className="rounded-xl border-2 border-[#087f73] bg-white p-5">
      <h4 className="font-semibold text-[#17322d]">{item ? 'Edit objective' : 'New objective'}</h4>
      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <label className={label}>
            Objective statement
            <textarea rows={3} value={form.statement} onChange={set('statement')} className={field}
              placeholder="Increase ART appointment adherence among adults from 71% to 90% by 31 December 2026." />
          </label>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className={label}>Baseline
              <input type="number" step="any" value={form.baseline} onChange={set('baseline')} className={field} />
            </label>
            <label className={label}>Target
              <input type="number" step="any" value={form.target} onChange={set('target')} className={field} />
            </label>
            <label className={label}>Unit
              <select value={form.unit} onChange={set('unit')} className={field}>
                {UNITS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            <label className={label}>Target date
              <input type="date" value={form.target_date} onChange={set('target_date')} className={field} />
            </label>
          </div>
          <label className={label}>
            Why it is achievable
            <span className="block text-xs font-normal text-[#4a6660]">Resources, staff or past results that make this target realistic.</span>
            <textarea rows={2} value={form.feasibility_evidence} onChange={set('feasibility_evidence')} className={field} />
          </label>
          <label className={label}>
            Why it matters
            <span className="block text-xs font-normal text-[#4a6660]">The effect on clients or the programme.</span>
            <textarea rows={2} value={form.relevance_rationale} onChange={set('relevance_rationale')} className={field} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !form.statement.trim()} className={primaryButton}>
              {busy ? 'Saving…' : item ? 'Save changes' : 'Save objective'}
            </button>
            <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
          </div>
        </div>
        <div className="space-y-4">
          <CoachPanel form={form} planTitle={plan.title} onUse={(statement) => setForm((prev) => ({ ...prev, statement }))} />
          <AiPanel
            enabled={aiEnabled}
            {...ai}
            disabled={!form.statement.trim()}
            onAsk={askAi}
            onUse={(statement) => setForm((prev) => ({ ...prev, statement }))}
          />
        </div>
      </div>
    </form>
  );
}

function CoachSummary({ item, planTitle }) {
  const coach = coachObjective(toForm(item), { planTitle });
  const notes = Object.values(coach.criteria).flatMap((c) => c.notes);
  if (!notes.length) return null;
  return (
    <details className="mt-3 rounded-lg bg-[#f7faf9] px-3 py-2 text-sm">
      <summary className={`cursor-pointer font-semibold ${coach.problems ? 'text-[#8a4b08]' : 'text-[#4d6660]'}`}>
        Coach: {coach.summary}
      </summary>
      <ul className="mt-2 space-y-1">
        {notes.map((note) => <CoachNote key={note.text} note={note} />)}
      </ul>
    </details>
  );
}

function ObjectiveCard({ api, item, index, activityCount, actionsPath, canEdit, onEdit, onDeleted, planTitle }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/objectives/${item.id}`, { method: 'DELETE' });
      onDeleted(`Objective ${index + 1} deleted.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setConfirming(false);
    }
  }

  const baseline = formatValue(item.baseline, item.unit);
  const target = formatValue(item.target, item.unit);
  const date = formatLongDate(item.target_date);
  return (
    <article className="rounded-xl border border-[#cddcd7] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Objective {index + 1}</p>
          <SmartBadges checks={item.smart_review?.checks} />
        </div>
        {canEdit && !confirming && (
          <div className="flex gap-2">
            <button type="button" onClick={onEdit} aria-label={`Edit objective ${index + 1}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-3 py-1.5 text-sm font-semibold text-[#087f73] hover:bg-[#f3f8f6]">
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete objective ${index + 1}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-3 py-1.5 text-sm font-semibold text-[#8f2b1c] hover:bg-[#fdf3f1]">
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete objective ${index + 1}?`} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">Delete this objective? This cannot be undone.</span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            {busy ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 font-semibold text-[#2e4a44]">Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <p className="mt-2 whitespace-pre-wrap font-semibold text-[#17322d]">{item.statement}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#2e4a44]">
        <span>
          <span className="text-[#4a6660]">Baseline</span> <b>{baseline ?? 'not set'}</b>
          {' '}<span className="mx-1 text-[#5f7a74]">→</span>{' '}
          <span className="text-[#4a6660]">Target</span> <b>{target ?? 'not set'}</b>
        </span>
        <span><span className="text-[#4a6660]">By</span> <b>{date ?? 'no date'}</b></span>
        {activityCount
          ? <span className="text-[#4d6660]">{activityCount} {activityCount === 1 ? 'activity' : 'activities'}</span>
          : <Link to={actionsPath} className="font-semibold text-[#8a4b08] hover:underline">No activity yet</Link>}
      </div>
      <CoachSummary item={item} planTitle={planTitle} />
      {(item.feasibility_evidence || item.relevance_rationale) && (
        <dl className="mt-3 grid gap-3 border-t border-[#e0e9e6] pt-3 text-sm sm:grid-cols-2">
          {item.feasibility_evidence && (
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Why it is achievable</dt><dd className="mt-0.5 text-[#2e4a44]">{item.feasibility_evidence}</dd></div>
          )}
          {item.relevance_rationale && (
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Why it matters</dt><dd className="mt-0.5 text-[#2e4a44]">{item.relevance_rationale}</dd></div>
          )}
        </dl>
      )}
    </article>
  );
}

export default function ObjectivesTab({ api, plan, objectives, loading, error, actions, canEdit, aiEnabled, actionsPath, onSaved }) {
  // null = nothing open, 'new' = adding, otherwise the id being edited.
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');

  const saved = (objective, isEdit) => {
    setEditing(null);
    setMessage(isEdit ? 'Objective updated.' : 'Objective added.');
    onSaved(objective, isEdit);
  };
  const open = (target) => {
    setMessage('');
    setEditing(target);
  };
  const activityCount = (id) => actions.filter((a) => String(a.objective_id) === String(id)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#17322d]">SMART Objectives</h3>
          <p className="text-sm text-[#4a6660]">
            Specific, Measurable, Achievable, Relevant and Time-bound. Every objective needs a baseline, a target and a date.
          </p>
        </div>
        {canEdit && editing === null && (
          <button type="button" onClick={() => open('new')} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Add objective
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-[#4a6660]">Loading objectives…</p>}

      {editing === 'new' && (
        <Editor api={api} plan={plan} aiEnabled={aiEnabled} onCancel={() => setEditing(null)} onSaved={saved} />
      )}

      {!loading && !objectives.length && editing !== 'new' && (
        <div className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-8 text-center text-sm text-[#4a6660]">
          No objectives yet.{canEdit ? ' Add the first one: what will improve, from what baseline, to what target, by when.' : ''}
        </div>
      )}

      {objectives.map((item, index) => (editing === item.id ? (
        <Editor key={item.id} api={api} plan={plan} item={item} aiEnabled={aiEnabled} onCancel={() => setEditing(null)} onSaved={saved} />
      ) : (
        <ObjectiveCard
          key={item.id}
          item={item}
          index={index}
          activityCount={activityCount(item.id)}
          actionsPath={actionsPath}
          canEdit={canEdit && editing === null}
          onEdit={() => open(item.id)}
          onDeleted={(text) => { setMessage(text); onSaved(null, false); }}
          api={api}
          planTitle={plan.title}
        />
      )))}
    </div>
  );
}
